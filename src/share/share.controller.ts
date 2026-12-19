import { Body, Controller, Get, Post, Query, Param } from '@nestjs/common';

import { Session, AllowAnonymous } from '@thallesp/nestjs-better-auth';

import type { UserSession } from '@thallesp/nestjs-better-auth';

import { ShareService } from './share.service';
import { ShareDocumentsDto } from './dto/share-documents.dto';

@Controller('share')
export class ShareController {
  constructor(private readonly shareService: ShareService) {}

  /**
   * POST /share/profile
   * Créer un QR Code pour partager son profil.
   */
  @Post('profile')
  async shareProfile(@Session() session: UserSession) {
    return this.shareService.shareProfile(session.user.id);
  }

  /**
   * GET /share/profile?token=...
   * Route publique pour consulter un profil partagé.
   */
  @AllowAnonymous()
  @Get('profile')
  async getSharedProfile(@Query('token') token: string) {
    return this.shareService.getSharedProfile(token);
  }

  /**
   * POST /share/documents
   * Créer un QR Code pour partager des documents.
   */
  @Post('documents')
  async shareDocuments(
    @Session() session: UserSession,
    @Body() dto: ShareDocumentsDto,
  ) {
    return this.shareService.shareDocuments(session.user.id, dto.documentIds);
  }

  /**
   * POST /share/documents/claim
   * Réclamer les documents d'un autre citoyen.
   */
  @Post('documents/claim')
  async claimSharedDocuments(
    @Session() session: UserSession,
    @Body('token') token: string,
  ) {
    return this.shareService.claimSharedDocuments(session.user.id, token);
  }

  /**
   * POST /share/profile/:shareId/revoke
   * Révoquer un partage de profil.
   */
  @Post('profile/:shareId/revoke')
  async revokeProfileShare(
    @Session() session: UserSession,
    @Param('shareId') shareId: string,
  ) {
    return this.shareService.revokeProfileShare(session.user.id, shareId);
  }
}
