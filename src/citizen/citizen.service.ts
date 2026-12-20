import {
  BadRequestException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';

import { prisma } from '../lib/prisma';

@Injectable()
export class CitizenService {
  /**
   * Récupérer le profil du citoyen connecté
   * GET /citizen/me
   */
  async getMe(userId: string) {
    const citizen = await prisma.citizen.findUnique({
      where: {
        user_id: userId,
      },
      include: {
        user: {
          select: {
            id: true,
            name: true,
            email: true,
            emailVerified: true,
            image: true,
            createdAt: true,
          },
        },
        person: true,
        enrolment: {
          include: {
            document: {
              include: {
                document_type: true,
              },
            },
          },
          orderBy: {
            created_at: 'desc',
          },
        },
      },
    });

    if (!citizen) {
      throw new NotFoundException('Profil citoyen introuvable.');
    }

    // Récupérer tous les documents associés
    const documents = citizen.enrolment.flatMap(
      (enrolment) => enrolment.document,
    );

    // Regrouper les documents par type
    const groupedDocuments = Object.values(
      documents.reduce(
        (acc, document) => {
          const type = document.document_type;

          if (!acc[type.id]) {
            acc[type.id] = {
              id: type.id,
              name: type.name,
              description: type.description,
              count: 0,
            };
          }

          acc[type.id].count++;

          return acc;
        },
        {} as Record<
          string,
          {
            id: string;
            name: string;
            description: string | null;
            count: number;
          }
        >,
      ),
    );

    return {
      message: 'Informations du citoyen récupérées.',
      data: {
        user: citizen.user,

        citizen: {
          id: citizen.id,
          national_unique_id: citizen.national_unique_id,

          person: {
            first_name: citizen.person.first_name,
            last_name: citizen.person.last_name,
            date_of_birth: citizen.person.date_of_birth,
            birth_place: citizen.person.birth_place,
            sex: citizen.person.sex,
            date_of_death: citizen.person.date_of_death,
          },
        },

        documents: {
          total: documents.length,
          available_types: groupedDocuments,
        },
      },
    };
  }

  /**
   * Lister les documents du citoyen connecté
   * GET /citizen/documents
   *
   * Retourne :
   * - Les documents personnels (OWNED)
   * - Les documents reçus par partage (SHARED)
   */
  async getDocuments(userId: string) {
    if (!userId || typeof userId !== 'string' || !userId.trim()) {
      throw new BadRequestException('Identifiant utilisateur invalide.');
    }
    // 1. Récupérer le citoyen connecté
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

    // =====================================================
    // 2. Récupérer les documents personnels
    // =====================================================

    const enrolments = await prisma.enrolment.findMany({
      where: {
        citizen_id: citizen.id,
      },
      include: {
        document: {
          include: {
            document_type: true,
          },
        },
      },
      orderBy: {
        created_at: 'desc',
      },
    });

    const ownedDocuments = enrolments.flatMap((enrolment) =>
      enrolment.document.map((document) => ({
        id: document.id,

        type: {
          id: document.document_type.id,
          name: document.document_type.name,
          description: document.document_type.description,
          evidence_strength: document.document_type.evidence_strength,
        },

        source: 'OWNED',

        enrolment: {
          id: enrolment.id,
          type: enrolment.enrolment_type,
          sync_status: enrolment.sync_status,
          created_at: enrolment.created_at,
        },

        created_at: document.created_at,
      })),
    );

    // =====================================================
    // 3. Récupérer les documents reçus par partage
    // =====================================================

    const receivedShares = await prisma.shared_document.findMany({
      where: {
        recipient_citizen_id: citizen.id,
      },
      orderBy: {
        received_at: 'desc',
      },
      select: {
        document_id: true,
        received_at: true,
      },
    });

    // Récupérer les identifiants des documents partagés
    const sharedDocumentIds = receivedShares.map(
      (shared) => shared.document_id,
    );

    // Récupérer les informations des documents
    const sharedDocuments =
      sharedDocumentIds.length > 0
        ? await prisma.document.findMany({
            where: {
              id: {
                in: sharedDocumentIds,
              },
            },
            include: {
              document_type: true,
            },
          })
        : [];

    // Associer chaque document à sa date de réception
    const receivedAtByDocumentId = new Map(
      receivedShares.map((shared) => [shared.document_id, shared.received_at]),
    );

    const sharedDocumentsFormatted = sharedDocuments.map((document) => ({
      id: document.id,

      type: {
        id: document.document_type.id,
        name: document.document_type.name,
        description: document.document_type.description,
        evidence_strength: document.document_type.evidence_strength,
      },

      source: 'SHARED',

      received_at: receivedAtByDocumentId.get(document.id),

      created_at: document.created_at,
    }));

    // =====================================================
    // 4. Combiner les deux catégories
    // =====================================================

    // Éviter les doublons si un document est à la fois
    // personnel et partagé avec le même citoyen.
    const ownedDocumentIds = new Set(
      ownedDocuments.map((document) => document.id),
    );

    const uniqueSharedDocuments = sharedDocumentsFormatted.filter(
      (document) => !ownedDocumentIds.has(document.id),
    );

    const documents = [...ownedDocuments, ...uniqueSharedDocuments].sort(
      (a, b) =>
        new Date(b.created_at).getTime() - new Date(a.created_at).getTime(),
    );

    // =====================================================
    // 5. Retourner le résultat
    // =====================================================

    return {
      message: 'Documents récupérés avec succès.',
      data: {
        total: documents.length,

        total_owned: ownedDocuments.length,

        total_shared: uniqueSharedDocuments.length,

        documents,
      },
    };
  }
  /**
   * Consulter un document particulier
   * GET /citizen/documents/:documentId
   */
  // async getDocumentDetails(userId: string, documentId: string) {
  //   if (!userId || typeof userId !== 'string' || !userId.trim()) {
  //     throw new BadRequestException('Identifiant utilisateur invalide.');
  //   }
  //   if (!documentId || typeof documentId !== 'string' || !documentId.trim()) {
  //     throw new BadRequestException('Identifiant document invalide.');
  //   }
  //   const citizen = await prisma.citizen.findUnique({
  //     where: {
  //       user_id: userId,
  //     },
  //     select: {
  //       id: true,
  //     },
  //   });

  //   if (!citizen) {
  //     throw new NotFoundException('Profil citoyen introuvable.');
  //   }

  //   const document = await prisma.document.findFirst({
  //     where: {
  //       id: documentId,

  //       enrolment: {
  //         citizen: {
  //           user_id: userId,
  //         },
  //       },
  //     },
  //     include: {
  //       document_type: true,
  //       enrolment: {
  //         select: {
  //           id: true,
  //           enrolment_type: true,
  //           sync_status: true,
  //           created_at: true,
  //         },
  //       },
  //     },
  //   });

  //   if (!document) {
  //     throw new NotFoundException('Document introuvable.');
  //   }

  //   return {
  //     message: 'Détails du document récupérés.',
  //     data: {
  //       id: document.id,

  //       type: {
  //         id: document.document_type.id,
  //         name: document.document_type.name,
  //         description: document.document_type.description,
  //         evidence_strength: document.document_type.evidence_strength,
  //         requires_mrz: document.document_type.requires_mrz,
  //         supports_ocr: document.document_type.supports_ocr,
  //         requires_original: document.document_type.requires_original,
  //       },

  //       enrolment: document.enrolment,

  //       created_at: document.created_at,
  //       updated_at: document.updated_at,
  //     },
  //   };
  // }

  /**
   * Consulter un document personnel ou partagé.
   * GET /citizen/documents/:documentId
   */
  async getDocumentDetails(userId: string, documentId: string) {
    if (!userId || typeof userId !== 'string' || !userId.trim()) {
      throw new BadRequestException('Identifiant utilisateur invalide.');
    }

    if (!documentId || typeof documentId !== 'string' || !documentId.trim()) {
      throw new BadRequestException('Identifiant document invalide.');
    }

    // 1. Récupérer le citoyen connecté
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

    // 2. Vérifier si le document appartient au citoyen
    const ownedDocument = await prisma.document.findFirst({
      where: {
        id: documentId,
        enrolment: {
          citizen: {
            user_id: userId,
          },
        },
      },
      select: {
        id: true,
      },
    });

    // 3. Vérifier si le document a été partagé avec le citoyen
    const sharedDocument = ownedDocument
      ? null
      : await prisma.shared_document.findFirst({
          where: {
            document_id: documentId,
            recipient_citizen_id: citizen.id,
          },
          select: {
            id: true,
          },
        });

    // 4. Vérifier les droits d'accès
    if (!ownedDocument && !sharedDocument) {
      throw new NotFoundException('Document introuvable.');
    }

    // 5. Récupérer les détails du document
    const document = await prisma.document.findUnique({
      where: {
        id: documentId,
      },
      include: {
        document_type: true,
        enrolment: {
          select: {
            id: true,
            enrolment_type: true,
            sync_status: true,
            created_at: true,
          },
        },
      },
    });

    if (!document) {
      throw new NotFoundException('Document introuvable.');
    }

    // 6. Retourner les informations
    return {
      message: 'Détails du document récupérés.',
      data: {
        id: document.id,

        source: ownedDocument ? 'OWNED' : 'SHARED',

        type: {
          id: document.document_type.id,
          name: document.document_type.name,
          description: document.document_type.description,
          evidence_strength: document.document_type.evidence_strength,
          requires_mrz: document.document_type.requires_mrz,
          supports_ocr: document.document_type.supports_ocr,
          requires_original: document.document_type.requires_original,
        },

        enrolment: document.enrolment,

        created_at: document.created_at,
        updated_at: document.updated_at,
      },
    };
  }

  /**
   * Récupérer les statistiques du citoyen connecté
   * GET /citizen/stats
   */
  async getStats(userId: string) {
    // 1. Vérifier l'existence du citoyen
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

    // 2. Récupérer les statistiques et les documents récents en parallèle
    const [totalDocuments, availableTypes, pendingSync, recentDocuments] =
      await Promise.all([
        // Nombre total de documents
        prisma.document.count({
          where: {
            enrolment: {
              citizen_id: citizen.id,
            },
          },
        }),

        // Nombre de types de documents différents
        prisma.document.groupBy({
          by: ['document_type_id'],
          where: {
            enrolment: {
              citizen_id: citizen.id,
            },
          },
        }),

        // Nombre d'enrôlements en attente de synchronisation
        prisma.enrolment.count({
          where: {
            citizen_id: citizen.id,
            sync_status: 'PENDING',
          },
        }),

        // Les 5 derniers documents
        prisma.document.findMany({
          where: {
            enrolment: {
              citizen_id: citizen.id,
            },
          },
          include: {
            document_type: {
              select: {
                id: true,
                name: true,
                description: true,
              },
            },
            enrolment: {
              select: {
                id: true,
                enrolment_type: true,
                sync_status: true,
                created_at: true,
              },
            },
          },
          orderBy: {
            created_at: 'desc',
          },
          take: 5,
        }),
      ]);

    // 3. Formater les documents récents
    const formattedRecentDocuments = recentDocuments.map((document) => ({
      id: document.id,

      type: {
        id: document.document_type.id,
        name: document.document_type.name,
        description: document.document_type.description,
      },

      enrolment: {
        id: document.enrolment.id,
        type: document.enrolment.enrolment_type,
        sync_status: document.enrolment.sync_status,
        created_at: document.enrolment.created_at,
      },

      created_at: document.created_at,
    }));

    // 4. Retourner les statistiques
    return {
      message: 'Statistiques du citoyen récupérées avec succès.',
      data: {
        documents: {
          documents: totalDocuments,
          available_types: availableTypes.length,
          pending_sync: pendingSync,
        },

        recent_documents: formattedRecentDocuments,
      },
    };
  }
}
