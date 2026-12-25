import React, { Suspense } from 'react';
import TrackBusClient from './[id]/TrackBusClient';

export default function TrackBusPage() {
  return (
    <Suspense
      fallback={
        <div className="min-h-screen flex items-center justify-center bg-slate-50 text-slate-600 text-sm font-semibold">
          Loading live bus tracker...
        </div>
      }
    >
      <TrackBusClient />
    </Suspense>
  );
}
