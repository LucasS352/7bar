import { extractNfceXmlInfo, resolveNfceUrls } from './nfce-xml.helper';

describe('nfce-xml.helper', () => {
  const sampleXml = `<?xml version="1.0" encoding="UTF-8"?>
<nfeProc versao="4.00" xmlns="http://www.portalfiscal.inf.br/nfe">
  <NFe xmlns="http://www.portalfiscal.inf.br/nfe">
    <infNFe Id="NFe35261200000000000199650010000001231000001234" versao="4.00">
      <ide><tpAmb>1</tpAmb></ide>
    </infNFe>
    <infNFeSupl>
      <qrCode><![CDATA[https://www.nfce.fazenda.sp.gov.br/qrcode?p=35261200000000000199650010000001231000001234|2|1|1|AABBCCDDEEFF&amp;extra=1]]></qrCode>
      <urlChave>https://www.nfce.fazenda.sp.gov.br/consulta</urlChave>
    </infNFeSupl>
  </NFe>
  <protNFe versao="4.00">
    <infProt>
      <tpAmb>1</tpAmb>
      <chNFe>35261200000000000199650010000001231000001234</chNFe>
      <dhRecbto>2026-12-08T16:00:02-03:00</dhRecbto>
      <nProt>135260000000001</nProt>
    </infProt>
  </protNFe>
</nfeProc>`;

  it('extrai qrCode com CDATA, urlChave, chNFe e ambiente do XML autorizado', () => {
    const info = extractNfceXmlInfo(sampleXml);
    expect(info.qrCode).toBe(
      'https://www.nfce.fazenda.sp.gov.br/qrcode?p=35261200000000000199650010000001231000001234|2|1|1|AABBCCDDEEFF&extra=1',
    );
    expect(info.urlChave).toBe('https://www.nfce.fazenda.sp.gov.br/consulta');
    expect(info.chave).toBe('35261200000000000199650010000001231000001234');
    expect(info.tpAmb).toBe(1);
    expect(info.nProt).toBe('135260000000001');
  });

  it('corrige nfceQrcode legado terminado em "?chNFe=" usando o XML salvo', () => {
    const resolved = resolveNfceUrls({
      nfceQrcode: 'https://www.nfce.fazenda.sp.gov.br/consulta?chNFe=',
      nfceXml: sampleXml,
      nfceChave: '35261200000000000199650010000001231000001234',
    });

    expect(resolved.nfceQrcode).toContain('|2|1|1|AABBCCDDEEFF');
    expect(resolved.nfceUrlChave).toBe('https://www.nfce.fazenda.sp.gov.br/consulta');
    expect(resolved.nfceAmbiente).toBe(1);
  });

  it('monta fallback por chave quando não há XML nem QR completo', () => {
    const resolved = resolveNfceUrls({
      nfceQrcode: 'https://www.nfce.fazenda.sp.gov.br/consulta?chNFe=',
      nfceXml: null,
      nfceChave: '35261200000000000199650010000001231000001234',
    });

    expect(resolved.nfceQrcode).toBe(
      'https://www.nfce.fazenda.sp.gov.br/consulta?chNFe=35261200000000000199650010000001231000001234',
    );
    expect(resolved.nfceUrlChave).toBe('https://www.nfce.fazenda.sp.gov.br/consulta');
  });
});
