ALTER TABLE "BusBooking" ADD COLUMN "passengerDetails" JSONB;
ALTER TABLE "BusBooking" ADD COLUMN "fareBreakdown" JSONB;

ALTER TABLE "PackageBooking" ADD COLUMN "passengerDetails" JSONB;
ALTER TABLE "PackageBooking" ADD COLUMN "fareBreakdown" JSONB;
