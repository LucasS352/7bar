import { Controller, Post, Get, Param, Body, Query, UseGuards, Request, Res, HttpStatus, HttpException } from '@nestjs/common';
import { JwtAuthGuard } from '../../auth/jwt-auth.guard';
import { DanfeService } from './danfe.service';
import { Response } from 'express';

@UseGuards(JwtAuthGuard)
@Controller('v1/fiscal/nfce')
export class DanfeController {
  constructor(private readonly danfeService: DanfeService) {}

  @Post(':saleId/cancelar')
  async cancelarNfce(
    @Param('saleId') saleId: string,
    @Body('motivo') motivo: string,
    @Request() req: any,
  ) {
    const userId = req.user.id || req.user.sub;
    return this.danfeService.cancelarNfce(saleId, motivo || 'Cancelamento solicitado pelo emitente', userId);
  }

  @Get(':saleId/status')
  async consultarStatus(
    @Param('saleId') saleId: string,
    @Request() req: any,
  ) {
    const userId = req.user.id || req.user.sub;
    return this.danfeService.consultarStatus(saleId, userId);
  }

  @Get(':saleId/danfe')
  async gerarDanfe(
    @Param('saleId') saleId: string,
    @Query('inline') inline: string,
    @Query('width') width: string,
    @Res() res: Response,
  ) {
    try {
      const parsedWidth = width ? Number(width) : 80;
      const { pdfBase64, filename } = await this.danfeService.gerarDanfe(saleId, {
        paperWidth: Number.isFinite(parsedWidth) ? parsedWidth : 80,
      });
      const pdfBuffer = Buffer.from(pdfBase64, 'base64');
      const disposition = inline === 'true' ? 'inline' : 'attachment';

      res.set({
        'Content-Type': 'application/pdf',
        'Content-Disposition': `${disposition}; filename="${filename}"`,
        'Content-Length': pdfBuffer.length,
      });

      res.end(pdfBuffer);
    } catch (error: any) {
      if (error instanceof HttpException) {
        return res.status(error.getStatus()).json({ message: error.message });
      }
      return res.status(HttpStatus.BAD_GATEWAY).json({ message: error.message || 'Falha ao gerar DANFE' });
    }
  }

  @Get(':saleId/xml')
  async baixarXml(
    @Param('saleId') saleId: string,
    @Res() res: Response,
  ) {
    try {
      const { xml, filename } = await this.danfeService.getXml(saleId);
      const xmlBuffer = Buffer.from(xml, 'utf-8');

      res.set({
        'Content-Type': 'application/xml; charset=utf-8',
        'Content-Disposition': `attachment; filename="${filename}"`,
        'Content-Length': xmlBuffer.length,
      });

      res.end(xmlBuffer);
    } catch (error: any) {
      if (error instanceof HttpException) {
        return res.status(error.getStatus()).json({ message: error.message });
      }
      return res.status(HttpStatus.INTERNAL_SERVER_ERROR).json({ message: error.message || 'Erro ao baixar XML' });
    }
  }
}
