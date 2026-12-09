<?php
declare(strict_types=1);

namespace App;

use NFePHP\DA\NFe\Danfce;
use NFePHP\DA\NFe\Danfe;

/**
 * DanfeGenerator — Gera o DANFE / DANFE NFC-e (PDF) usando sped-da.
 *
 * Recebe o XML autorizado (modelo 65 NFC-e ou modelo 55 NF-e) e retorna o PDF em base64.
 * Requer extensões PHP: gd, mbstring (instaladas via Dockerfile).
 */
class DanfeGenerator
{
    public function gerar(array $payload): array
    {
        $xml        = $payload['xml']        ?? '';
        $logo       = $payload['logo']       ?? ''; // Base64 opcional (PNG/JPG)
        $paperWidth = (int) ($payload['paperWidth'] ?? 80);
        $cancelada  = !empty($payload['cancelada']);

        if (empty($xml)) {
            throw new \InvalidArgumentException('XML da NFC-e/NF-e não fornecido.');
        }

        // Suprime E_DEPRECATED durante a renderização (tecnickcom/tc-lib-barcode no PHP 8.2+)
        // para não contaminar a saída JSON do Slim.
        $prevReporting = error_reporting(E_ALL & ~E_DEPRECATED & ~E_NOTICE);
        $prevDisplay   = ini_get('display_errors');
        ini_set('display_errors', '0');

        $tmpLogoFile = null;

        try {
            if (!empty($logo)) {
                $cleanLogo = preg_replace('/^data:image\/[^;]+;base64,/', '', (string) $logo);
                $logoData  = base64_decode((string) $cleanLogo, true);
                if ($logoData !== false && strlen($logoData) > 0) {
                    $tmpLogoFile = tempnam(sys_get_temp_dir(), 'logo_');
                    if ($tmpLogoFile !== false) {
                        file_put_contents($tmpLogoFile, $logoData);
                    } else {
                        $tmpLogoFile = null;
                    }
                }
            }

            $modelo = $this->detectModelo($xml);

            if ($modelo === '55') {
                $danfe = new Danfe($xml);
                if ($tmpLogoFile !== null) {
                    $danfe->logoParameters($tmpLogoFile, 'C');
                }
                $danfe->creditsIntegratorFooter('Pratic PDV');
                $pdf = $danfe->render();
            } else {
                $danfce = $this->createDanfce($xml);
                $width  = ($paperWidth >= 58 && $paperWidth <= 80) ? $paperWidth : 80;
                $danfce->setPaperWidth($width);
                $danfce->setMargins(2);
                $danfce->setPrintResume(false);
                if ($cancelada) {
                    $danfce->setAsCanceled();
                }
                $danfce->creditsIntegratorFooter('Pratic PDV');
                $pdf = $danfce->render($tmpLogoFile ?? '');
            }

            return [
                'status'    => 'ok',
                'modelo'    => $modelo,
                'pdfBase64' => base64_encode($pdf),
                'size'      => strlen($pdf),
            ];
        } catch (\Throwable $e) {
            throw new \RuntimeException('Erro ao gerar DANFE: ' . $e->getMessage(), 0, $e);
        } finally {
            error_reporting($prevReporting);
            if ($prevDisplay !== false) {
                ini_set('display_errors', (string) $prevDisplay);
            }
            if ($tmpLogoFile !== null && is_file($tmpLogoFile)) {
                @unlink($tmpLogoFile);
            }
        }
    }

    private function detectModelo(string $xml): string
    {
        $prevErrors = libxml_use_internal_errors(true);
        try {
            $sxml = simplexml_load_string($xml);
            if ($sxml !== false) {
                $modNode = $sxml->NFe->infNFe->ide->mod ?? $sxml->infNFe->ide->mod ?? null;
                if ($modNode !== null) {
                    $mod = trim((string) $modNode);
                    if ($mod === '55' || $mod === '65') {
                        return $mod;
                    }
                }
            }
        } finally {
            libxml_clear_errors();
            libxml_use_internal_errors($prevErrors);
        }

        return strpos($xml, '<mod>55</mod>') !== false ? '55' : '65';
    }

    /**
     * Instancia Danfce suprimindo a linha "Frete R$" quando vFrete <= 0.
     */
    private function createDanfce(string $xml): Danfce
    {
        return new class($xml) extends Danfce {
            public function __construct(string $xml)
            {
                parent::__construct($xml);
                $frete = (float) $this->getTagValue($this->ICMSTot, 'vFrete');
                if ($frete <= 0.0) {
                    $this->bloco4H = 13.0;
                }
            }

            protected function blocoIV($y)
            {
                $qtd = $this->det->length;
                $valor = (float) $this->getTagValue($this->ICMSTot, 'vNF');
                $desconto = (float) $this->getTagValue($this->ICMSTot, 'vDesc');
                $frete = (float) $this->getTagValue($this->ICMSTot, 'vFrete');
                $bruto = $valor + $desconto - $frete;

                $aFont = ['font' => $this->fontePadrao, 'size' => 8, 'style' => ''];
                $this->pdf->textBox($this->margem, $y, $this->wPrint / 2, 3, 'Qtde total de itens', $aFont, 'T', 'L', false, '', false);
                $y1 = $this->pdf->textBox($this->margem + $this->wPrint / 2, $y, $this->wPrint / 2, 3, (string) $qtd, $aFont, 'T', 'R', false, '', false);

                $this->pdf->textBox($this->margem, $y + $y1, $this->wPrint / 2, 3, 'Valor Total R$', $aFont, 'T', 'L', false, '', false);
                $y2 = $this->pdf->textBox($this->margem + $this->wPrint / 2, $y + $y1, $this->wPrint / 2, 3, number_format($bruto, 2, ',', '.'), $aFont, 'T', 'R', false, '', false);

                $this->pdf->textBox($this->margem, $y + $y1 + $y2, $this->wPrint / 2, 3, 'Desconto R$', $aFont, 'T', 'L', false, '', false);
                $y3 = $this->pdf->textBox($this->margem + $this->wPrint / 2, $y + $y1 + $y2, $this->wPrint / 2, 3, number_format($desconto, 2, ',', '.'), $aFont, 'T', 'R', false, '', false);

                $yOffset = $y + $y1 + $y2 + $y3;
                if ($frete > 0.0) {
                    $this->pdf->textBox($this->margem, $yOffset, $this->wPrint / 2, 3, 'Frete R$', $aFont, 'T', 'L', false, '', false);
                    $yFrete = $this->pdf->textBox($this->margem + $this->wPrint / 2, $yOffset, $this->wPrint / 2, 3, number_format($frete, 2, ',', '.'), $aFont, 'T', 'R', false, '', false);
                    $yOffset += $yFrete;
                }

                $fsize = $this->paperwidth < 70 ? 8 : 10;
                $aFontBold = ['font' => $this->fontePadrao, 'size' => $fsize, 'style' => 'B'];
                $this->pdf->textBox($this->margem, $yOffset, $this->wPrint / 2, 3, 'Valor a Pagar R$', $aFontBold, 'T', 'L', false, '', false);
                $this->pdf->textBox($this->margem + $this->wPrint / 2, $yOffset, $this->wPrint / 2, 3, number_format($valor, 2, ',', '.'), $aFontBold, 'T', 'R', false, '', false);

                $this->pdf->dashedHLine($this->margem, $this->bloco4H + $y, $this->wPrint, 0.1, 30);
                return $this->bloco4H + $y;
            }
        };
    }
}
