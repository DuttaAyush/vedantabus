import React, { Suspense } from 'react';
import CustomizePackageClient from './[id]/CustomizePackageClient';

export default function CustomizePackagePage() {
  return (
    <Suspense
      fallback={
        <div className="min-h-screen flex items-center justify-center bg-slate-50 text-slate-600 text-sm font-semibold">
          Loading package customizer...
        </div>
      }
    >
      <CustomizePackageClient />
    </Suspense>
  );
}
