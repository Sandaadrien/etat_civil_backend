import { Injectable, BadRequestException } from '@nestjs/common';

import { prisma } from '../lib/prisma';
import { HistoryQueryDto } from './dto/history-query.dto';
import { Prisma } from 'generated/prisma/client';

type HistoryEnrolment = Prisma.enrolmentGetPayload<{
  include: {
    citizen: {
      include: {
        person: {
          include: {
            contact_method: true;
          };
        };
      };
    };
    document: {
      select: {
        id: true;
      };
    };
  };
}>;

@Injectable()
export class HistoryService {
  /**
   * Relations nécessaires pour récupérer les informations.
   */
  private readonly historyInclude = {
    citizen: {
      include: {
        person: {
          include: {
            contact_method: {
              where: {
                type: 'PHONE' as const,
              },
            },
          },
        },
      },
    },
    document: {
      select: {
        id: true,
      },
    },
  };

  /**
   * Déterminer l'étape actuelle du dossier.
   *
   * Attention : approximation en attendant
   * l'ajout de current_step dans le schéma Prisma.
   */
  private getCurrentStep(enrolment: HistoryEnrolment): string {
    if (enrolment.sync_status === 'SYNCED') {
      return 'Soumission';
    }

    if (enrolment.document.length > 0) {
      return 'Synchronisation';
    }

    return 'Documents';
  }

  /**
   * Formater les données retournées par l'API.
   */
  private formatHistory(enrolment: HistoryEnrolment) {
    const person = enrolment.citizen.person;

    const fullName = [person.first_name, person.last_name]
      .filter(Boolean)
      .join(' ');

    return {
      reference: enrolment.application_id,
      demandeur: fullName,
      dateCreation: enrolment.created_at,
      etape: this.getCurrentStep(enrolment),
      status: enrolment.sync_status,
    };
  }

  /**
   * Convertir une date YYYY-MM-DD en intervalle.
   */
  private parseDateRange(value: string) {
    const dateRegex = /^\d{4}-\d{2}-\d{2}$/;

    if (!dateRegex.test(value)) {
      return null;
    }

    const start = new Date(`${value}T00:00:00.000Z`);

    if (
      Number.isNaN(start.getTime()) ||
      start.toISOString().slice(0, 10) !== value
    ) {
      return null;
    }

    const end = new Date(start);
    end.setUTCDate(end.getUTCDate() + 1);

    return {
      start,
      end,
    };
  }

  /**
   * GET /history
   *
   * Récupérer tous les historiques avec pagination.
   */
  async getAllHistory(query: HistoryQueryDto) {
    const page = query.page ?? 1;
    const perPage = query.perPage ?? 10;

    const skip = query.skip ?? (page - 1) * perPage;

    const [histories, total] = await Promise.all([
      prisma.enrolment.findMany({
        skip,
        take: perPage,

        include: this.historyInclude,

        orderBy: {
          created_at: 'desc',
        },
      }),

      prisma.enrolment.count(),
    ]);

    return {
      data: histories.map((item) => this.formatHistory(item)),

      pagination: {
        total,
        page: Math.floor(skip / perPage) + 1,
        perPage,
        skip,
        totalPages: Math.ceil(total / perPage),
        hasNextPage: skip + histories.length < total,
        hasPreviousPage: skip > 0,
      },
    };
  }

  /**
   * GET /findHistory?search=...
   *
   * Recherche globale.
   */
  async filterHistory(search: string) {
    if (!search || !search.trim()) {
      throw new BadRequestException(
        'Veuillez fournir une valeur de recherche.',
      );
    }

    const value = search.trim();

    const orConditions: any[] = [
      // Recherche par référence
      {
        application_id: {
          contains: value,
          mode: 'insensitive',
        },
      },

      // Recherche par nom, prénom ou téléphone
      {
        citizen: {
          person: {
            OR: [
              {
                first_name: {
                  contains: value,
                  mode: 'insensitive',
                },
              },
              {
                last_name: {
                  contains: value,
                  mode: 'insensitive',
                },
              },
              {
                contact_method: {
                  some: {
                    type: 'PHONE',
                    value: {
                      contains: value,
                      mode: 'insensitive',
                    },
                  },
                },
              },
            ],
          },
        },
      },
    ];

    // Recherche par date
    const dateRange = this.parseDateRange(value);

    if (dateRange) {
      orConditions.push({
        created_at: {
          gte: dateRange.start,
          lt: dateRange.end,
        },
      });
    }

    const histories = await prisma.enrolment.findMany({
      where: {
        OR: orConditions,
      },

      include: this.historyInclude,

      orderBy: {
        created_at: 'desc',
      },
    });

    return {
      search: value,
      total: histories.length,

      data: histories.map((item) => this.formatHistory(item)),
    };
  }
}
