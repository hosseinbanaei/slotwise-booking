import "reflect-metadata";
import { randomUUID } from "node:crypto";
import { ConsoleLogger, Logger, Module } from "@nestjs/common";
import type { OnApplicationShutdown } from "@nestjs/common";
import { APP_GUARD, NestFactory } from "@nestjs/core";
import type { NestExpressApplication } from "@nestjs/platform-express";
import { DocumentBuilder, SwaggerModule } from "@nestjs/swagger";
import { ThrottlerGuard, ThrottlerModule } from "@nestjs/throttler";
import cookieParser from "cookie-parser";
import helmet from "helmet";
import { config } from "./config.js";
import { closeDb } from "./db.js";
import { Errors, redact } from "./common.js";
import { AuthController, AuthGuard } from "./auth.js";
import { AppointmentsController } from "./appointments.js";
import { BusinessController } from "./business.js";
import { PublicController } from "./public.js";
import { BillingController, StripeWebhookController } from "./billing.js";
import { EventsController, HealthController, PlatformController } from "./platform.js";
import { Jobs } from "./jobs.js";
import { rate } from "./rate.js";

@Module({
  imports: [ThrottlerModule.forRoot([rate(600).default])],
  controllers: [AuthController, AppointmentsController, BusinessController, PublicController, BillingController,
    StripeWebhookController, PlatformController, EventsController, HealthController],
  providers: [Jobs, { provide: APP_GUARD, useClass: ThrottlerGuard }, { provide: APP_GUARD, useClass: AuthGuard }],
})
class AppModule implements OnApplicationShutdown {
  async onApplicationShutdown() { await closeDb(); }
}

export async function createApp() {
  const production = config.NODE_ENV === "production";
  const app = await NestFactory.create<NestExpressApplication>(AppModule, {
    rawBody: true,
    logger: new ConsoleLogger({ json: production, logLevels: config.NODE_ENV === "test" ? ["error"] : ["log", "warn", "error"] }),
  });
  app.set("trust proxy", config.TRUST_PROXY);
  app.setGlobalPrefix("api");
  const http = new Logger("Http");
  app.use((req: any, res: any, next: () => void) => {
    req.id = randomUUID();
    res.setHeader("x-request-id", req.id);
    const started = Date.now();
    res.on("finish", () => http.log({ requestId: req.id, method: req.method, path: redact(req.path), status: res.statusCode, ms: Date.now() - started }));
    next();
  });
  app.use(helmet());
  app.use(cookieParser());
  app.useGlobalFilters(new Errors());
  app.enableShutdownHooks();
  const docs = new DocumentBuilder().setTitle("Slotwise API").setVersion("1.0")
    .setDescription("Sessions use the sw_session cookie. Every request that changes data must send the header `x-slotwise: 1`.")
    .addCookieAuth("sw_session").build();
  SwaggerModule.setup("api/docs", app, () => SwaggerModule.createDocument(app, docs), { jsonDocumentUrl: "api/docs.json" });
  return app;
}
