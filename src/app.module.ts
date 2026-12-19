import { OcrModule } from './ocr/ocr.module';
import { Module } from '@nestjs/common';
import { AppController } from './app.controller';
import { AppService } from './app.service';
import { AuthModule } from '@thallesp/nestjs-better-auth';
import { auth } from './lib/auth';
import { ConfigModule } from '@nestjs/config';
import { AgentsModule } from './agents/agents.module';
import { GeographyModule } from './geography/geography.module';
import { EnrolmentModule } from './enrolment/enrolment.module';
import { ReferenceModule } from './reference/reference.module';
import { DocumentTypeService } from './document-type/document-type.service';
import { DocumentTypeModule } from './document-type/document-type.module';
import { UploadsModule } from './uploads/uploads.module';
import { DashboardController } from './dashboard/dashboard.controller';
import { DashboardService } from './dashboard/dashboard.service';
import { DashboardModule } from './dashboard/dashboard.module';
import { ActivationModule } from './activation/activation.module';
import { OauthModule } from './oauth/oauth.module';
import { CitizenAuthController } from './citizen-auth/citizen-auth.controller';
import { CitizenAuthModule } from './citizen-auth/citizen-auth.module';
import { PersonneService } from './personne/personne.service';
import { PersonneModule } from './personne/personne.module';
import { CitizenController } from './citizen/citizen.controller';
import { CitizenModule } from './citizen/citizen.module';
import { HistoryModule } from './history/history.module';
import { ShareModule } from './share/share.module';

@Module({
  imports: [
    AuthModule.forRoot({
      auth,
    }),
    ConfigModule.forRoot({
      isGlobal: true,
    }),
    AgentsModule,
    GeographyModule,
    EnrolmentModule,
    ReferenceModule,
    DocumentTypeModule,
    UploadsModule,
    DashboardModule,
    ActivationModule,
    OauthModule,
    CitizenAuthModule,
    PersonneModule,
    OcrModule,
    CitizenModule,
    HistoryModule,
    ShareModule,
  ],
  controllers: [
    AppController,
    DashboardController,
    CitizenAuthController,
    CitizenController,
  ],
  providers: [
    AppService,
    DocumentTypeService,
    DashboardService,
    PersonneService,
  ],
})
export class AppModule {}
