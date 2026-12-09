export interface NfceXmlInfo {
  qrCode?: string;
  urlChave?: string;
  chave?: string;
  tpAmb?: number;
  nProt?: string;
  dhRecbto?: string;
}

function cleanXmlTagContent(raw?: string): string | undefined {
  if (!raw) return undefined;
  let value = raw.trim();
  const cdata = value.match(/^<!\[CDATA\[([\s\S]*?)\]\]>$/);
  if (cdata) value = cdata[1].trim();
  value = value
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'");
  return value || undefined;
}

function extractTag(xml: string, tag: string): string | undefined {
  const regex = new RegExp(`<(?:[a-zA-Z0-9_]+:)?${tag}[^>]*>([\\s\\S]*?)<\\/(?:[a-zA-Z0-9_]+:)?${tag}>`, 'i');
  const match = xml.match(regex);
  return cleanXmlTagContent(match?.[1]);
}

/**
 * Extrai QR Code, URL de consulta por chave e metadados oficiais de um XML NFC-e.
 */
export function extractNfceXmlInfo(xml?: string | null): NfceXmlInfo {
  if (!xml) return {};

  const qrCode = extractTag(xml, 'qrCode');
  const urlChave = extractTag(xml, 'urlChave');
  const chave = extractTag(xml, 'chNFe');
  const tpAmbStr = extractTag(xml, 'tpAmb');
  const nProt = extractTag(xml, 'nProt');
  const dhRecbto = extractTag(xml, 'dhRecbto');
  const tpAmb = tpAmbStr === '1' ? 1 : tpAmbStr === '2' ? 2 : undefined;

  return { qrCode, urlChave, chave, tpAmb, nProt, dhRecbto };
}

function isIncompleteQrCode(qr?: string | null): boolean {
  if (!qr || !qr.trim()) return true;
  const trimmed = qr.trim();
  // Bug legado: NfceEmissor gravava '?chNFe=' vazio quando $nota['chave'] não existia
  if (trimmed.endsWith('?chNFe=')) return true;
  return false;
}

/**
 * Resolve QR Code e URL de consulta da NFC-e usando o XML salvo quando o campo salvo está vazio/incompleto.
 */
export function resolveNfceUrls(input: {
  nfceQrcode?: string | null;
  nfceXml?: string | null;
  nfceChave?: string | null;
}): { nfceQrcode: string | null; nfceUrlChave: string | null; nfceAmbiente: number | null } {
  const xmlInfo = extractNfceXmlInfo(input.nfceXml);
  const qrFromDb = isIncompleteQrCode(input.nfceQrcode) ? undefined : input.nfceQrcode?.trim();
  const chave = input.nfceChave || xmlInfo.chave || null;
  const amb = xmlInfo.tpAmb ?? (qrFromDb?.includes('homologacao') ? 2 : undefined) ?? null;

  const fallbackConsulta =
    amb === 2
      ? 'https://www.homologacao.nfce.fazenda.sp.gov.br/consulta'
      : 'https://www.nfce.fazenda.sp.gov.br/consulta';

  const nfceUrlChave = xmlInfo.urlChave || fallbackConsulta;
  const nfceQrcode =
    xmlInfo.qrCode ||
    qrFromDb ||
    (chave ? `${nfceUrlChave}?chNFe=${chave}` : null);

  return {
    nfceQrcode,
    nfceUrlChave: chave ? nfceUrlChave : null,
    nfceAmbiente: amb,
  };
}
