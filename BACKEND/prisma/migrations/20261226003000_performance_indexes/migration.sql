-- Performance indexes for frequently filtered and sorted columns

CREATE INDEX IF NOT EXISTS "Route_originCity_destinationCity_idx" ON "Route"("originCity", "destinationCity");

CREATE INDEX IF NOT EXISTS "Trip_status_departureDatetime_idx" ON "Trip"("status", "departureDatetime");
CREATE INDEX IF NOT EXISTS "Trip_routeId_busId_departureDatetime_idx" ON "Trip"("routeId", "busId", "departureDatetime");

CREATE INDEX IF NOT EXISTS "BusBooking_tripId_status_idx" ON "BusBooking"("tripId", "status");
CREATE INDEX IF NOT EXISTS "BusBooking_userId_bookingDate_idx" ON "BusBooking"("userId", "bookingDate");
CREATE INDEX IF NOT EXISTS "BusBooking_status_paymentExpiresAt_idx" ON "BusBooking"("status", "paymentExpiresAt");

CREATE INDEX IF NOT EXISTS "TourPackage_category_isActive_idx" ON "TourPackage"("category", "isActive");

CREATE INDEX IF NOT EXISTS "PackageBooking_userId_travelDate_idx" ON "PackageBooking"("userId", "travelDate");
CREATE INDEX IF NOT EXISTS "PackageBooking_packageId_status_idx" ON "PackageBooking"("packageId", "status");
CREATE INDEX IF NOT EXISTS "PackageBooking_status_paymentExpiresAt_idx" ON "PackageBooking"("status", "paymentExpiresAt");

CREATE INDEX IF NOT EXISTS "SupportTicket_userId_status_idx" ON "SupportTicket"("userId", "status");
