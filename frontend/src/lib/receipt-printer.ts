import { createElement } from 'react';
import { flushSync } from 'react-dom';
import { createRoot } from 'react-dom/client';
import { QRCodeSVG } from 'qrcode.react';
import { toast } from 'sonner';
import { api } from './api';
import { escapeHtml } from './escape-html';

export interface PrintableReceiptItem {
  code?: string | null;
  name: string;
  unit?: string | null;
  quantity: number;
  priceUnit: number;
  subtotal: number;
}

export interface PrintableReceiptPayment {
  method: string;
  label?: string | null;
  value: number;
  troco?: number;
}

export interface PrintableReceiptSale {
  id: string;
  createdAt?: string | Date;
  operatorName?: string | null;
  subtotal?: number;
  discount?: number;
  total: number;
  change?: number;
  items: PrintableReceiptItem[];
  payments: PrintableReceiptPayment[];
  customerCpf?: string | null;
  customerName?: string | null;
  emitirNfce?: boolean;
  nfceStatus?: string | null;
  nfceNumero?: number | null;
  nfceSerie?: number | null;
  nfceChave?: string | null;
  nfceProtocolo?: string | null;
  nfceQrcode?: string | null;
  nfceUrlChave?: string | null;
  nfceAmbiente?: number | null;
  nfceAutorizadaEm?: string | Date | null;
}

export interface PrintableTenantConfig {
  name?: string | null;
  razaoSocial?: string | null;
  nomeFantasia?: string | null;
  cnpj?: string | null;
  ie?: string | null;
  crt?: number | null;
  logradouro?: string | null;
  numero?: string | null;
  complemento?: string | null;
  bairro?: string | null;
  municipio?: string | null;
  uf?: string | null;
  cep?: string | null;
  telefone?: string | null;
  phone?: string | null;
  address?: string | null;
  endereco?: string | null;
  nfceAmbiente?: number | null;
  receiptFooter?: string | null;
}

const PAYMENT_METHOD_LABELS: Record<string, string> = {
  dinheiro: 'DINHEIRO',
  pix: 'PIX',
  credito: 'CARTÃO DE CRÉDITO',
  debito: 'CARTÃO DE DÉBITO',
  consumo_funcionario: 'CONSUMO COLABORADOR',
};

function formatCnpj(raw?: string | null): string {
  const digits = String(raw || '').replace(/\D/g, '');
  if (digits.length === 14) {
    return digits.replace(/^(\d{2})(\d{3})(\d{3})(\d{4})(\d{2})$/, '$1.$2.$3/$4-$5');
  }
  return String(raw || '');
}

function formatCpfOrCnpj(raw?: string | null): string {
  const digits = String(raw || '').replace(/\D/g, '');
  if (digits.length === 11) {
    return `CPF ${digits.replace(/^(\d{3})(\d{3})(\d{3})(\d{2})$/, '$1.$2.$3-$4')}`;
  }
  if (digits.length === 14) {
    return `CNPJ ${digits.replace(/^(\d{2})(\d{3})(\d{3})(\d{4})(\d{2})$/, '$1.$2.$3/$4-$5')}`;
  }
  return String(raw || '');
}

function formatAccessKey(chave?: string | null): string {
  const digits = String(chave || '').replace(/\D/g, '');
  if (!digits) return '';
  const groups = digits.match(/.{1,4}/g) || [digits];
  if (groups.length === 11) {
    return `${groups.slice(0, 6).join(' ')}\n${groups.slice(6).join(' ')}`;
  }
  return groups.join(' ');
}

function buildIssuerAddress(tenant?: PrintableTenantConfig | null): string {
  if (!tenant) return '';
  if (tenant.address) return tenant.address;
  if (tenant.endereco) return tenant.endereco;

  const streetParts = [
    tenant.logradouro,
    tenant.numero ? `nº ${tenant.numero}` : '',
    tenant.complemento,
  ].filter(Boolean);

  const cityParts = [
    tenant.bairro,
    [tenant.municipio, tenant.uf].filter(Boolean).join(' - '),
    tenant.cep ? `CEP ${tenant.cep}` : '',
  ].filter(Boolean);

  return [streetParts.join(', '), cityParts.join(' · ')].filter(Boolean).join(' - ');
}

function inferAmbiente(sale: PrintableReceiptSale, tenant?: PrintableTenantConfig | null): number {
  if (sale.nfceAmbiente === 1 || sale.nfceAmbiente === 2) return sale.nfceAmbiente;
  if (sale.nfceQrcode?.includes('homologacao')) return 2;
  if (sale.nfceUrlChave?.includes('homologacao')) return 2;
  if (tenant?.nfceAmbiente === 1 || tenant?.nfceAmbiente === 2) return tenant.nfceAmbiente;
  return 1;
}

function resolveQrAndUrlChave(sale: PrintableReceiptSale, ambiente: number): { qrText: string; urlChave: string } {
  const defaultConsulta =
    ambiente === 2
      ? 'https://www.homologacao.nfce.fazenda.sp.gov.br/consulta'
      : 'https://www.nfce.fazenda.sp.gov.br/consulta';

  const urlChave = (sale.nfceUrlChave || '').trim() || defaultConsulta;
  const rawQr = (sale.nfceQrcode || '').trim();
  const qrValid = rawQr.length > 0 && !rawQr.endsWith('?chNFe=');
  const qrText = qrValid ? rawQr : (sale.nfceChave ? `${urlChave}?chNFe=${sale.nfceChave}` : '');

  return { qrText, urlChave };
}

function renderQrSvgMarkup(value: string): string {
  if (!value || typeof document === 'undefined') return '';
  const container = document.createElement('div');
  const root = createRoot(container);
  try {
    flushSync(() => {
      root.render(
        createElement(QRCodeSVG, {
          value,
          size: 168,
          level: 'M',
          marginSize: 2,
          bgColor: '#ffffff',
          fgColor: '#000000',
        }),
      );
    });
    return container.innerHTML;
  } catch (err) {
    console.error('Erro ao gerar SVG do QR Code NFC-e:', err);
    return '';
  } finally {
    root.unmount();
  }
}

function formatBrl(value: number): string {
  return Number(value || 0).toFixed(2).replace('.', ',');
}

function formatPaymentLabel(p: PrintableReceiptPayment): string {
  if (p.label) return p.label.toUpperCase();
  return PAYMENT_METHOD_LABELS[p.method] || p.method.toUpperCase();
}

export function buildReceiptHtml(
  sale: PrintableReceiptSale,
  tenantConfig?: PrintableTenantConfig | null,
  options?: { isReprint?: boolean },
): string {
  const isFiscalDanfe = Boolean(
    sale.nfceChave &&
    (sale.nfceStatus === 'autorizada' || sale.nfceStatus === 'cancelada'),
  );
  const isCanceled = sale.nfceStatus === 'cancelada';

  const emissionDate = sale.createdAt ? new Date(sale.createdAt) : new Date();
  const dateTimeStr = emissionDate.toLocaleString('pt-BR');
  const authDateStr = sale.nfceAutorizadaEm
    ? new Date(sale.nfceAutorizadaEm).toLocaleString('pt-BR')
    : dateTimeStr;

  const companyName =
    tenantConfig?.razaoSocial || tenantConfig?.nomeFantasia || tenantConfig?.name || 'Estabelecimento';
  const fantasyName =
    tenantConfig?.nomeFantasia && tenantConfig.nomeFantasia !== companyName
      ? tenantConfig.nomeFantasia
      : '';
  const cnpj = formatCnpj(tenantConfig?.cnpj);
  const ie = (tenantConfig?.ie || '').trim();
  const address = buildIssuerAddress(tenantConfig);
  const phone = tenantConfig?.telefone || tenantConfig?.phone || '';
  const footerMsg = tenantConfig?.receiptFooter || 'Obrigado pela preferência! Volte sempre!';
  const crt = tenantConfig?.crt ?? 1;

  const ambiente = inferAmbiente(sale, tenantConfig);
  const { qrText, urlChave } = isFiscalDanfe
    ? resolveQrAndUrlChave(sale, ambiente)
    : { qrText: '', urlChave: '' };
  const qrSvg = isFiscalDanfe && qrText ? renderQrSvgMarkup(qrText) : '';

  const subtotalVal = Number(sale.subtotal ?? sale.total ?? 0);
  const discountVal = Number(sale.discount ?? 0);
  const totalVal = Number(sale.total ?? 0);
  const changeVal = Number(
    sale.change ??
      sale.payments.reduce((acc, p) => acc + Number(p.troco || 0), 0),
  );

  const itemsHtml = isFiscalDanfe
    ? `
      <table class="fiscal-items">
        <thead>
          <tr>
            <th>Cod</th>
            <th>Descrição</th>
            <th class="r">Qtde</th>
            <th>Un</th>
            <th class="r">Vl.Un</th>
            <th class="r">Total</th>
          </tr>
        </thead>
        <tbody>
          ${sale.items
            .map(
              (item, idx) => `
            <tr>
              <td>${escapeHtml(item.code || String(idx + 1).padStart(3, '0'))}</td>
              <td>${escapeHtml(item.name)}</td>
              <td class="r">${Number(item.quantity)}</td>
              <td>${escapeHtml(item.unit || 'UN')}</td>
              <td class="r">${formatBrl(Number(item.priceUnit || 0))}</td>
              <td class="r"><b>${formatBrl(Number(item.subtotal || 0))}</b></td>
            </tr>
          `,
            )
            .join('')}
        </tbody>
      </table>
    `
    : sale.items
        .map(
          (item, idx) => `
        <div class="item">
          <div class="item-header">
            <span class="item-num">${String(idx + 1).padStart(2, '0')}</span>
            <span class="item-name">${escapeHtml(item.name)}</span>
            <span class="item-total">R$ ${formatBrl(Number(item.subtotal || 0))}</span>
          </div>
          <div class="item-detail">
            ${Number(item.quantity)} ${escapeHtml(item.unit || 'UN')} x R$ ${formatBrl(Number(item.priceUnit || 0))}
          </div>
        </div>
      `,
        )
        .join('');

  const paymentsHtml = sale.payments
    .map(
      (p) => `
    <div class="payment-row">
      <span>${escapeHtml(formatPaymentLabel(p))}</span>
      <span>R$ ${formatBrl(Number(p.value || 0))}</span>
    </div>
  `,
    )
    .join('');

  const consumerText = sale.customerCpf
    ? `CONSUMIDOR - ${escapeHtml(formatCpfOrCnpj(sale.customerCpf))}${sale.customerName ? ` - ${escapeHtml(sale.customerName)}` : ''}`
    : sale.customerName
      ? `CONSUMIDOR: ${escapeHtml(sale.customerName)}`
      : 'CONSUMIDOR NÃO IDENTIFICADO';

  const nfceNumStr = sale.nfceNumero ? String(sale.nfceNumero).padStart(9, '0') : '—';
  const nfceSerieStr = String(sale.nfceSerie || 1).padStart(3, '0');
  const formattedKey = formatAccessKey(sale.nfceChave);

  const fiscalTitle = isCanceled
    ? 'DANFE NFC-e — DOCUMENTO CANCELADO'
    : 'DANFE NFC-e — Documento Auxiliar da Nota Fiscal de Consumidor Eletrônica';

  const nonFiscalLabel = options?.isReprint
    ? 'REIMPRESSÃO DE CUPOM (NÃO FISCAL)'
    : 'CUPOM NÃO FISCAL';

  return `<!DOCTYPE html>
<html lang="pt-BR">
<head>
  <meta charset="UTF-8" />
  <title>${isFiscalDanfe ? `DANFE NFC-e nº ${nfceNumStr}` : 'Cupom'}</title>
  <style>
    * { margin: 0; padding: 0; box-sizing: border-box; }
    @page { size: 80mm auto; margin: 3mm 2.5mm; }
    body {
      font-family: ${isFiscalDanfe ? "'Arial', 'Helvetica', sans-serif" : "'Courier New', Courier, monospace"};
      font-size: ${isFiscalDanfe ? '11.5px' : '15px'};
      width: 75mm;
      color: #000;
      background: #fff;
      line-height: 1.35;
    }
    .center { text-align: center; }
    .bold { font-weight: bold; }
    .mono { font-family: 'Courier New', Courier, monospace; }
    .divider { border-top: 1px dashed #000; margin: 6px 0; }
    .header { text-align: center; margin-bottom: 5px; }
    .header .company { font-size: ${isFiscalDanfe ? '13.5px' : '19px'}; font-weight: bold; text-transform: uppercase; line-height: 1.2; }
    .header .subtitle { font-size: ${isFiscalDanfe ? '10.5px' : '13px'}; margin-top: 1.5px; }
    .danfe-title { text-align: center; font-weight: bold; font-size: 11px; margin: 4px 0 2px; }
    .danfe-subtitle { text-align: center; font-size: 10px; margin-bottom: 4px; }
    .homolog-banner {
      text-align: center; font-weight: bold; font-size: 10.5px;
      border: 1px solid #000; padding: 3px 4px; margin: 5px 0;
    }
    .label-row { text-align: center; font-weight: bold; font-size: 16px; margin: 6px 0; letter-spacing: 0.5px; }
    .meta { display: flex; justify-content: space-between; font-size: ${isFiscalDanfe ? '10.5px' : '13.5px'}; margin: 3px 0; }
    table.fiscal-items { width: 100%; border-collapse: collapse; font-size: 10px; margin: 4px 0; }
    table.fiscal-items th { border-bottom: 1px dashed #000; padding: 2px 2px; text-align: left; font-weight: bold; }
    table.fiscal-items td { padding: 2.5px 2px; vertical-align: top; word-break: break-word; }
    table.fiscal-items .r { text-align: right; white-space: nowrap; }
    .item { margin: 6px 0; }
    .item-header { display: flex; justify-content: space-between; font-weight: bold; font-size: 15px; }
    .item-num { min-width: 24px; }
    .item-name { flex: 1; margin: 0 5px; word-break: break-word; }
    .item-total { white-space: nowrap; }
    .item-detail { font-size: 13px; padding-left: 26px; margin-top: 2px; }
    .totals { margin-top: 4px; }
    .totals-row { display: flex; justify-content: space-between; margin: 2.5px 0; font-size: ${isFiscalDanfe ? '11.5px' : '15px'}; }
    .totals-row.grand { font-size: ${isFiscalDanfe ? '13.5px' : '19px'}; font-weight: bold; margin-top: 4px; }
    .payment-row { display: flex; justify-content: space-between; margin: 2.5px 0; font-size: ${isFiscalDanfe ? '11px' : '15px'}; }
    .change-row { display: flex; justify-content: space-between; font-weight: bold; font-size: ${isFiscalDanfe ? '12px' : '17px'}; margin-top: 3px; }
    .fiscal-block { text-align: center; font-size: 10.5px; margin: 5px 0; line-height: 1.35; }
    .access-key { font-family: 'Courier New', Courier, monospace; font-size: 10px; font-weight: bold; letter-spacing: 0.2px; margin-top: 3px; white-space: pre-line; }
    .qr-wrap { display: flex; justify-content: center; margin: 7px 0; }
    .qr-wrap svg { width: 168px; height: 168px; display: block; }
    .legal-note { text-align: center; font-size: 9.5px; margin-top: 6px; line-height: 1.3; }
    .footer { text-align: center; font-size: ${isFiscalDanfe ? '10.5px' : '13px'}; margin-top: 8px; line-height: 1.35; }
    @media print {
      html, body { width: 80mm; }
    }
  </style>
</head>
<body>
  <div class="header">
    <div class="company">${escapeHtml(companyName)}</div>
    ${fantasyName ? `<div class="subtitle">${escapeHtml(fantasyName)}</div>` : ''}
    ${cnpj ? `<div class="subtitle">CNPJ: ${escapeHtml(cnpj)}${ie ? ` &nbsp;|&nbsp; IE: ${escapeHtml(ie)}` : ''}</div>` : (ie ? `<div class="subtitle">IE: ${escapeHtml(ie)}</div>` : '')}
    ${address ? `<div class="subtitle">${escapeHtml(address)}</div>` : ''}
    ${phone ? `<div class="subtitle">Tel: ${escapeHtml(phone)}</div>` : ''}
  </div>
  <div class="divider"></div>
  ${
    isFiscalDanfe
      ? `
    <div class="danfe-title">${escapeHtml(fiscalTitle)}</div>
    <div class="danfe-subtitle">Não permite aproveitamento de crédito de ICMS</div>
    ${ambiente === 2 ? `<div class="homolog-banner">EMITIDA EM AMBIENTE DE HOMOLOGAÇÃO - SEM VALOR FISCAL</div>` : ''}
  `
      : `
    <div class="label-row">${escapeHtml(nonFiscalLabel)}</div>
    <div class="meta"><span>${escapeHtml(dateTimeStr)}</span><span>Venda #${escapeHtml(String(sale.id || '').slice(0, 8))}</span></div>
    <div class="meta"><span>Operador: ${escapeHtml(sale.operatorName || 'Operador')}</span></div>
  `
  }
  <div class="divider"></div>
  ${itemsHtml}
  <div class="divider"></div>
  <div class="totals">
    <div class="totals-row"><span>Qtde. total de itens</span><span>${sale.items.length}</span></div>
    ${subtotalVal !== totalVal || discountVal > 0 ? `<div class="totals-row"><span>SUBTOTAL</span><span>R$ ${formatBrl(subtotalVal)}</span></div>` : ''}
    ${discountVal > 0 ? `<div class="totals-row"><span>DESCONTO</span><span>-R$ ${formatBrl(discountVal)}</span></div>` : ''}
    <div class="totals-row grand"><span>VALOR A PAGAR</span><span>R$ ${formatBrl(totalVal)}</span></div>
  </div>
  <div class="divider"></div>
  <div class="totals-row bold"><span>FORMA DE PAGAMENTO</span><span>VALOR PAGO</span></div>
  ${paymentsHtml}
  ${changeVal > 0 ? `<div class="change-row"><span>TROCO</span><span>R$ ${formatBrl(changeVal)}</span></div>` : ''}
  ${
    isFiscalDanfe
      ? `
    <div class="divider"></div>
    <div class="fiscal-block">
      <div class="bold">Consulte pela Chave de Acesso em:</div>
      <div style="word-break: break-all;">${escapeHtml(urlChave)}</div>
      <div class="access-key">${escapeHtml(formattedKey)}</div>
    </div>
    <div class="divider"></div>
    <div class="fiscal-block">
      <div class="bold">${consumerText}</div>
      <div class="bold" style="margin-top: 3px;">NFC-e nº ${escapeHtml(nfceNumStr)} &nbsp; Série ${escapeHtml(nfceSerieStr)} &nbsp; ${escapeHtml(dateTimeStr)}</div>
      ${sale.nfceProtocolo ? `<div>Protocolo de Autorização: <b>${escapeHtml(sale.nfceProtocolo)}</b></div>` : ''}
      ${sale.nfceProtocolo ? `<div>Data de Autorização: ${escapeHtml(authDateStr)}</div>` : ''}
      ${sale.operatorName ? `<div>Operador: ${escapeHtml(sale.operatorName)}</div>` : ''}
    </div>
    ${
      qrSvg
        ? `<div class="qr-wrap">${qrSvg}</div>`
        : qrText
          ? `<div class="fiscal-block mono" style="word-break:break-all;font-size:9px;">QR Code: ${escapeHtml(qrText)}</div>`
          : ''
    }
    ${
      crt === 1 || crt === 2
        ? `<div class="legal-note">Documento emitido por ME ou EPP optante pelo Simples Nacional. Não gera direito a crédito fiscal de ICMS, de ISS e de IPI.</div>`
        : ''
    }
  `
      : ''
  }
  <div class="divider"></div>
  <div class="footer">${escapeHtml(footerMsg)}</div>
  <br/><br/>
</body>
</html>`;
}

export function printSaleReceipt(
  sale: PrintableReceiptSale,
  tenantConfig?: PrintableTenantConfig | null,
  options?: { isReprint?: boolean },
): void {
  const receiptHtml = buildReceiptHtml(sale, tenantConfig, options);
  const printWin = window.open('', '_blank', 'width=380,height=720,toolbar=0,menubar=0,scrollbars=0');
  if (!printWin) {
    toast.error('Popup bloqueado. Permita pop-ups para imprimir o cupom.');
    return;
  }
  let triggered = false;
  const triggerPrint = () => {
    if (triggered) return;
    triggered = true;
    setTimeout(() => {
      printWin.focus();
      printWin.print();
      setTimeout(() => printWin.close(), 800);
    }, 250);
  };
  printWin.onload = triggerPrint;
  printWin.document.open();
  printWin.document.write(receiptHtml);
  printWin.document.close();
  if (printWin.document.readyState === 'complete') {
    triggerPrint();
  }
}

export async function openOfficialDanfePdf(
  saleId: string,
  options?: { mode?: 'preview' | 'download'; filename?: string; width?: 58 | 80 },
): Promise<void> {
  const mode = options?.mode ?? 'preview';
  const width = options?.width ?? 80;
  try {
    const res = await api.get(`/v1/fiscal/nfce/${saleId}/danfe`, {
      params: { inline: mode === 'preview' ? 'true' : 'false', width },
      responseType: 'blob',
    });

    const blob = new Blob([res.data], { type: 'application/pdf' });
    const blobUrl = URL.createObjectURL(blob);
    const filename = options?.filename || `danfe_nfce_${saleId.slice(0, 8)}.pdf`;

    if (mode === 'preview') {
      const win = window.open(blobUrl, '_blank');
      if (win) {
        setTimeout(() => URL.revokeObjectURL(blobUrl), 60_000);
        return;
      }
      toast.info('Pop-up bloqueado — baixando o PDF oficial do DANFE NFC-e.');
    }

    const link = document.createElement('a');
    link.href = blobUrl;
    link.download = filename;
    document.body.appendChild(link);
    link.click();
    link.remove();
    setTimeout(() => URL.revokeObjectURL(blobUrl), 15_000);
  } catch (err: any) {
    let msg = 'Erro ao gerar DANFE PDF.';
    const rawData = err?.response?.data;
    if (rawData instanceof Blob) {
      try {
        const parsed = JSON.parse(await rawData.text());
        if (parsed?.message) msg = parsed.message;
      } catch {
        // Mantém fallback
      }
    } else if (rawData?.message) {
      msg = rawData.message;
    }
    toast.error(msg);
  }
}

export async function downloadSaleXml(saleId: string, fallbackFilename?: string): Promise<void> {
  try {
    const res = await api.get(`/v1/fiscal/nfce/${saleId}/xml`, { responseType: 'blob' });
    const disposition = String(res.headers?.['content-disposition'] || '');
    const match = disposition.match(/filename="?([^"]+)"?/i);
    const filename = match?.[1] || fallbackFilename || `nfce_${saleId.slice(0, 8)}.xml`;

    const blob = new Blob([res.data], { type: 'application/xml' });
    const blobUrl = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = blobUrl;
    link.download = filename;
    document.body.appendChild(link);
    link.click();
    link.remove();
    setTimeout(() => URL.revokeObjectURL(blobUrl), 10_000);
  } catch (err: any) {
    let msg = 'XML da NFC-e não disponível para esta venda.';
    const rawData = err?.response?.data;
    if (rawData instanceof Blob) {
      try {
        const parsed = JSON.parse(await rawData.text());
        if (parsed?.message) msg = parsed.message;
      } catch {
        // Mantém fallback
      }
    } else if (rawData?.message) {
      msg = rawData.message;
    }
    toast.error(msg);
  }
}
