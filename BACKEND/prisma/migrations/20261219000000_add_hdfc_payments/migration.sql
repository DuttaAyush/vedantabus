-- HDFC SmartGateway payment lifecycle and reconciliation records.
CREATE TYPE "PaymentProvider" AS ENUM ('HDFC_SMARTGATEWAY');
CREATE TYPE "PaymentStatus" AS ENUM ('CREATED', 'PENDING', 'SUCCESS', 'FAILED', 'CANCELLED', 'EXPIRED', 'REFUND_PENDING', 'REFUNDED');
CREATE TYPE "PaymentBookingType" AS ENUM ('BUS', 'PACKAGE');
CREATE TYPE "RefundStatus" AS ENUM ('CREATED', 'PENDING', 'SUCCESS', 'FAILED');

ALTER TABLE "BusBooking" ADD COLUMN "paymentExpiresAt" TIMESTAMP(3);
ALTER TABLE "PackageBooking" ADD COLUMN "paymentExpiresAt" TIMESTAMP(3);

CREATE TABLE "Payment" (
    "id" TEXT NOT NULL,
    "provider" "PaymentProvider" NOT NULL DEFAULT 'HDFC_SMARTGATEWAY',
    "bookingType" "PaymentBookingType" NOT NULL,
    "busBookingId" TEXT,
    "packageBookingId" TEXT,
    "merchantOrderId" TEXT NOT NULL,
    "providerOrderId" TEXT,
    "providerTransactionId" TEXT,
    "checkoutSessionId" TEXT,
    "idempotencyKey" TEXT NOT NULL,
    "amount" DECIMAL(10,2) NOT NULL,
    "currency" TEXT NOT NULL DEFAULT 'INR',
    "status" "PaymentStatus" NOT NULL DEFAULT 'CREATED',
    "paymentMethod" TEXT,
    "providerErrorCode" TEXT,
    "providerErrorMessage" TEXT,
    "gatewayPayload" JSONB,
    "expiresAt" TIMESTAMP(3) NOT NULL,
    "paidAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "Payment_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "Payment_one_booking" CHECK (("busBookingId" IS NULL) <> ("packageBookingId" IS NULL))
);

CREATE TABLE "PaymentEvent" (
    "id" TEXT NOT NULL,
    "paymentId" TEXT NOT NULL,
    "providerEventId" TEXT,
    "eventType" TEXT NOT NULL,
    "verified" BOOLEAN NOT NULL DEFAULT false,
    "payload" JSONB,
    "receivedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "PaymentEvent_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "PaymentRefund" (
    "id" TEXT NOT NULL,
    "paymentId" TEXT NOT NULL,
    "merchantRefundId" TEXT NOT NULL,
    "providerRefundId" TEXT,
    "amount" DECIMAL(10,2) NOT NULL,
    "status" "RefundStatus" NOT NULL DEFAULT 'CREATED',
    "reason" TEXT,
    "providerErrorCode" TEXT,
    "providerErrorMessage" TEXT,
    "gatewayPayload" JSONB,
    "completedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "PaymentRefund_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "Payment_merchantOrderId_key" ON "Payment"("merchantOrderId");
CREATE UNIQUE INDEX "Payment_idempotencyKey_key" ON "Payment"("idempotencyKey");
CREATE UNIQUE INDEX "Payment_one_success_bus_idx" ON "Payment"("busBookingId") WHERE "status" IN ('SUCCESS', 'REFUND_PENDING', 'REFUNDED') AND "busBookingId" IS NOT NULL;
CREATE UNIQUE INDEX "Payment_one_success_pkg_idx" ON "Payment"("packageBookingId") WHERE "status" IN ('SUCCESS', 'REFUND_PENDING', 'REFUNDED') AND "packageBookingId" IS NOT NULL;
CREATE INDEX "Payment_busBookingId_idx" ON "Payment"("busBookingId");
CREATE INDEX "Payment_packageBookingId_idx" ON "Payment"("packageBookingId");
CREATE INDEX "Payment_status_expiresAt_idx" ON "Payment"("status", "expiresAt");
CREATE UNIQUE INDEX "PaymentEvent_providerEventId_key" ON "PaymentEvent"("providerEventId");
CREATE INDEX "PaymentEvent_paymentId_receivedAt_idx" ON "PaymentEvent"("paymentId", "receivedAt");
CREATE UNIQUE INDEX "PaymentRefund_merchantRefundId_key" ON "PaymentRefund"("merchantRefundId");
CREATE INDEX "PaymentRefund_paymentId_status_idx" ON "PaymentRefund"("paymentId", "status");

ALTER TABLE "Payment" ADD CONSTRAINT "Payment_busBookingId_fkey" FOREIGN KEY ("busBookingId") REFERENCES "BusBooking"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "Payment" ADD CONSTRAINT "Payment_packageBookingId_fkey" FOREIGN KEY ("packageBookingId") REFERENCES "PackageBooking"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "PaymentEvent" ADD CONSTRAINT "PaymentEvent_paymentId_fkey" FOREIGN KEY ("paymentId") REFERENCES "Payment"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "PaymentRefund" ADD CONSTRAINT "PaymentRefund_paymentId_fkey" FOREIGN KEY ("paymentId") REFERENCES "Payment"("id") ON DELETE CASCADE ON UPDATE CASCADE;
