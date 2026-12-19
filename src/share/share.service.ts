import {
  Injectable,
  NotFoundException,
  BadRequestException,
  ConflictException,
} from '@nestjs/common';

import { createHash, randomBytes } from 'crypto';
import QRCode from 'qrcode';

import { prisma } from '../lib/prisma';

@Injectable()
export class ShareService {
  private readonly VALIDITY_DAYS = 10;

  /**
   * Générer un token aléatoire sécurisé.
   */
  private generateToken(): string {
    return randomBytes(32).toString('hex');
  }

  /**
   * Calculer le hash SHA-256 du token.
   */
  private hashToken(token: string): string {
    return createHash('sha256').update(token).digest('hex');
  }

  /**
   * Calculer la date d'expiration.
   */
  private getExpirationDate(): Date {
    const date = new Date();

    date.setDate(date.getDate() + this.VALIDITY_DAYS);

    return date;
  }

  /**
   * Construire le lien public du frontend.
   */
  private createFrontendUrl(route: string, token: string): string {
    const frontendUrl = process.env.FRONTEND_URL;

    if (!frontendUrl) {
      throw new Error('FRONTEND_URL non configuré.');
    }

    const url = new URL(route, frontendUrl);

    url.searchParams.set('token', token);

    return url.toString();
  }

  /**
   * Générer le QR Code en base64.
   */
  private async generateQRCode(url: string): Promise<string> {
    return QRCode.toDataURL(url, {
      errorCorrectionLevel: 'H',
      type: 'image/png',
      width: 350,
      margin: 2,
    });
  }

  /**
   * Retrouver le citoyen depuis son utilisateur Better Auth.
   */
  private async getCitizen(userId: string) {
    const citizen = await prisma.citizen.findUnique({
      where: {
        user_id: userId,
      },
      select: {
        id: true,
      },
    });

    if (!citizen) {
      throw new NotFoundException('Profil citoyen introuvable.');
    }

    return citizen;
  }

  // =====================================================
  // 1. PARTAGE DU PROFIL
  // =====================================================

  /**
   * Créer un lien temporaire de partage du profil.
   */
  async shareProfile(userId: string) {
    const citizen = await this.getCitizen(userId);

    const token = this.generateToken();
    const tokenHash = this.hashToken(token);

    const expiresAt = this.getExpirationDate();

    await prisma.profile_share.create({
      data: {
        citizen_id: citizen.id,
        token_hash: tokenHash,
        expires_at: expiresAt,
      },
    });

    const shareUrl = this.createFrontendUrl('/sharedProfile', token);

    const qrCode = await this.generateQRCode(shareUrl);

    return {
      message: 'Lien de partage du profil créé avec succès.',
      data: {
        share_url: shareUrl,
        qr_code: qrCode,
        expires_at: expiresAt,
        validity_days: this.VALIDITY_DAYS,
      },
    };
  }

  /**
   * Consulter un profil partagé.
   * Route publique : aucun utilisateur connecté nécessaire.
   */
  async getSharedProfile(token: string) {
    if (!token || token.length !== 64) {
      throw new BadRequestException('Token invalide.');
    }

    const tokenHash = this.hashToken(token);

    const share = await prisma.profile_share.findFirst({
      where: {
        token_hash: tokenHash,
        expires_at: {
          gt: new Date(),
        },
        revoked_at: null,
      },
      include: {
        citizen: {
          include: {
            person: {
              include: {
                country: true,
                contact_method: {
                  where: {
                    type: 'PHONE',
                    is_verified: true,
                  },
                  select: {
                    value: true,
                    is_primary: true,
                  },
                },
              },
            },
          },
        },
      },
    });

    if (!share) {
      throw new NotFoundException('Lien de partage invalide ou expiré.');
    }

    await prisma.profile_share.update({
      where: {
        id: share.id,
      },
      data: {
        last_accessed_at: new Date(),
      },
    });

    const person = share.citizen.person;

    const primaryPhone =
      person.contact_method.find((contact) => contact.is_primary) ??
      person.contact_method[0];

    return {
      message: 'Profil partagé récupéré avec succès.',
      data: {
        first_name: person.first_name,
        last_name: person.last_name,
        date_of_birth: person.date_of_birth,
        birth_place: person.birth_place,
        sex: person.sex,

        country_of_birth: {
          name: person.country.name,
          iso2_code: person.country.iso2_code,
        },

        phone: primaryPhone?.value ?? null,
      },
      expires_at: share.expires_at,
    };
  }

  // =====================================================
  // 2. PARTAGE DES DOCUMENTS
  // =====================================================

  /**
   * Créer un partage contenant plusieurs documents.
   *
   * Le propriétaire est toujours identifié par Better Auth.
   */
  async shareDocuments(userId: string, documentIds: string[]) {
    const citizen = await this.getCitizen(userId);

    const uniqueDocumentIds = [...new Set(documentIds)];

    if (uniqueDocumentIds.length === 0) {
      throw new BadRequestException('Sélectionne au moins un document.');
    }

    // Vérifier que TOUS les documents appartiennent
    // au citoyen connecté.
    const documents = await prisma.document.findMany({
      where: {
        id: {
          in: uniqueDocumentIds,
        },
        enrolment: {
          citizen_id: citizen.id,
        },
      },
      select: {
        id: true,
      },
    });

    if (documents.length !== uniqueDocumentIds.length) {
      throw new BadRequestException(
        'Certains documents sont inexistants ou ne vous appartiennent pas.',
      );
    }

    const token = this.generateToken();
    const tokenHash = this.hashToken(token);

    const expiresAt = this.getExpirationDate();

    /*     const share = await prisma.document_share.create({
      data: {
        owner_citizen_id: citizen.id,
        token_hash: tokenHash,
        expires_at: expiresAt,

        items: {
          create: uniqueDocumentIds.map((documentId) => ({
            document_id: documentId,
          })),
        },
      },
    }); */
    const share = await prisma.document_share.create({
      data: {
        owner_citizen_id: citizen.id,
        token_hash: tokenHash,
        expires_at: expiresAt,
      },
    });

    // Créer séparément les éléments du partage
    await prisma.document_share_item.createMany({
      data: documentIds.map((documentId) => ({
        share_id: share.id,
        document_id: documentId,
      })),
    });

    const shareUrl = this.createFrontendUrl('/sharedDocuments', token);

    const qrCode = await this.generateQRCode(shareUrl);

    return {
      message: 'Partage des documents créé avec succès.',
      data: {
        share_id: share.id,
        share_url: shareUrl,
        qr_code: qrCode,
        documents_count: uniqueDocumentIds.length,
        expires_at: expiresAt,
        validity_days: this.VALIDITY_DAYS,
      },
    };
  }

  /**
   * Réclamer un partage de documents.
   *
   * Le destinataire doit être authentifié.
   * Un seul citoyen peut réclamer le partage.
   */
  async claimSharedDocuments(userId: string, token: string) {
    if (!token || token.length !== 64) {
      throw new BadRequestException('Token invalide.');
    }

    const recipient = await this.getCitizen(userId);

    const tokenHash = this.hashToken(token);
    const now = new Date();

    /*     const result = await prisma.$transaction(async (tx) => {
      // Vérifier que le partage existe et est encore disponible.
      const share = await tx.document_share.findUnique({
        where: {
          token_hash: tokenHash,
        },
        select: {
          id: true,
          owner_citizen_id: true,
        },
      });

      if (!share) {
        throw new NotFoundException(
          'Partage introuvable.',
        );
      }

      if (share.owner_citizen_id === recipient.id) {
        throw new BadRequestException(
          'Vous ne pouvez pas réclamer votre propre partage.',
        );
      }

      // Opération atomique :
      // seul le premier destinataire peut modifier la ligne.
      const updated = await tx.document_share.updateMany({
        where: {
          id: share.id,
          token_hash: tokenHash,
          claimed_at: null,
          recipient_citizen_id: null,
          revoked_at: null,
          expires_at: {
            gt: now,
          },
        },
        data: {
          claimed_at: now,
          recipient_citizen_id: recipient.id,
        },
      });

      if (updated.count !== 1) {
        throw new ConflictException(
          'Ce partage a déjà été utilisé, révoqué ou a expiré.',
        );
      }

      // Récupérer les documents sélectionnés.
      const shareWithItems =
        await tx.document_share.findUnique({
          where: {
            id: share.id,
          },
          include: {
            items: {
              select: {
                document_id: true,
              },
            },
          },
        });

      if (!shareWithItems) {
        throw new NotFoundException(
          'Partage introuvable.',
        );
      }

      // Inscrire les documents dans la liste du destinataire.
      await tx.shared_document.createMany({
        data: shareWithItems.items.map((item) => ({
          document_id: item.document_id,
          recipient_citizen_id: recipient.id,
          source_share_id: share.id,
        })),
        skipDuplicates: true,
      });

      return {
        share_id: share.id,
        documents_count: shareWithItems.items.length,
      };
    }); */

    const result = await prisma.$transaction(async (tx) => {
      const share = await tx.document_share.findUnique({
        where: {
          token_hash: tokenHash,
        },
        select: {
          id: true,
          owner_citizen_id: true,
        },
      });

      if (!share) {
        throw new NotFoundException('Partage introuvable.');
      }

      if (share.owner_citizen_id === recipient.id) {
        throw new BadRequestException(
          'Vous ne pouvez pas réclamer votre propre partage.',
        );
      }

      // Réclamation atomique : un seul destinataire.
      const updated = await tx.document_share.updateMany({
        where: {
          id: share.id,
          token_hash: tokenHash,
          claimed_at: null,
          recipient_citizen_id: null,
          revoked_at: null,
          expires_at: {
            gt: now,
          },
        },
        data: {
          claimed_at: now,
          recipient_citizen_id: recipient.id,
        },
      });

      if (updated.count !== 1) {
        throw new ConflictException(
          'Ce partage a déjà été utilisé, révoqué ou a expiré.',
        );
      }

      // Récupérer le partage sans include.
      const shareWithItems = await tx.document_share.findUnique({
        where: {
          id: share.id,
        },
      });

      if (!shareWithItems) {
        throw new NotFoundException('Partage introuvable.');
      }

      // Récupérer les documents séparément.
      const items = await tx.document_share_item.findMany({
        where: {
          share_id: share.id,
        },
        select: {
          document_id: true,
        },
      });

      if (items.length === 0) {
        throw new BadRequestException('Ce partage ne contient aucun document.');
      }

      // Ajouter les documents au destinataire.
      await tx.shared_document.createMany({
        data: items.map((item) => ({
          document_id: item.document_id,
          recipient_citizen_id: recipient.id,
          source_share_id: share.id,
        })),
        skipDuplicates: true,
      });

      return {
        share_id: share.id,
        documents_count: items.length,
      };
    });

    return {
      message: 'Documents partagés récupérés avec succès.',
      data: {
        share_id: result.share_id,
        documents_received: result.documents_count,
        status: 'SHARED',
      },
    };
  }

  /**
   * Révoquer un lien de partage de profil.
   */
  async revokeProfileShare(userId: string, shareId: string) {
    const citizen = await this.getCitizen(userId);

    const result = await prisma.profile_share.updateMany({
      where: {
        id: shareId,
        citizen_id: citizen.id,
        revoked_at: null,
      },
      data: {
        revoked_at: new Date(),
      },
    });

    if (result.count === 0) {
      throw new NotFoundException('Partage introuvable.');
    }

    return {
      message: 'Partage de profil révoqué.',
    };
  }
}
