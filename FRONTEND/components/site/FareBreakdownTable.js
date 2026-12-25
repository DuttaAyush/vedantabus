'use client';

export default function FareBreakdownTable({ fareBreakdown, totalAmount, seatCount = 1 }) {
  const total = Number(fareBreakdown?.totalAmount ?? totalAmount ?? 0);
  const addons = Array.isArray(fareBreakdown?.addons) ? fareBreakdown.addons : [];
  const hasStructured = Boolean(fareBreakdown && typeof fareBreakdown.baseFare === 'number');

  const inferredTaxes = hasStructured ? Number(fareBreakdown.taxes || 0) : Math.round(total - total / 1.05);
  const inferredBase = hasStructured ? Number(fareBreakdown.baseFare) : Math.max(0, total - inferredTaxes);
  const discountAmount = Number(fareBreakdown?.discountAmount || 0);
  const discountCode = fareBreakdown?.discountCode || null;

  return (
    <div className="rounded-xl border border-slate-200 overflow-hidden bg-slate-50/60">
      <div className="px-4 py-2.5 bg-slate-100/80 border-b border-slate-200 flex items-center justify-between">
        <span className="text-[11px] font-bold uppercase tracking-wider text-slate-700">
          Fare Breakdown
        </span>
        <span className="text-[10px] font-semibold text-slate-500">INR (₹)</span>
      </div>
      <div className="p-4 space-y-2 text-xs text-slate-700">
        <div className="flex justify-between">
          <span>Base Ticket / Package Fare ({seatCount} {seatCount > 1 ? 'units' : 'unit'})</span>
          <span className="font-semibold text-slate-900">₹{inferredBase.toLocaleString('en-IN')}</span>
        </div>

        {addons.map((a, idx) => (
          <div key={idx} className="flex justify-between">
            <span>{a.label}</span>
            <span className="font-semibold text-slate-900">+₹{Number(a.amount || 0).toLocaleString('en-IN')}</span>
          </div>
        ))}

        {discountAmount > 0 && (
          <div className="flex justify-between text-emerald-700 font-semibold">
            <span>Coupon Discount{discountCode ? ` (${discountCode})` : ''}</span>
            <span>-₹{discountAmount.toLocaleString('en-IN')}</span>
          </div>
        )}

        <div className="flex justify-between">
          <span>GST &amp; Taxes (5%)</span>
          <span className="font-semibold text-slate-900">₹{inferredTaxes.toLocaleString('en-IN')}</span>
        </div>

        <div className="flex justify-between text-emerald-700">
          <span>Convenience / Aggregator Fee</span>
          <span className="font-semibold">₹0 (FREE)</span>
        </div>

        <div className="pt-2.5 mt-1 border-t border-slate-200 flex justify-between items-center text-sm font-extrabold text-slate-900">
          <span>Total Amount Paid</span>
          <span className="text-brand-scarlet">₹{total.toLocaleString('en-IN')}</span>
        </div>
      </div>
    </div>
  );
}
