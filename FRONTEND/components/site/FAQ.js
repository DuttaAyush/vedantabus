'use client';
import { useState } from 'react';
import JsonLd from '@/components/seo/JsonLd';
import { buildFaqJsonLd } from '@/lib/seo';

const faqs = [
  {
    question: 'How do I know my assigned bus vehicle number plate?',
    answer:
      'Unlike aggregators, we allocate and print your exact fleet registration number (e.g. MH-31-AP-4921) right on your digital pass upon booking. If a fleet swap occurs at the depot, an automated SMS alerts you 2 hours before departure.',
  },
  {
    question: 'Can I select single sleeper berths or female-only rows?',
    answer:
      'Yes! Our seat selection layout allows you to view upper and lower deck berths, including single sleeper rows and female-reserved berths marked in pink.',
  },
  {
    question: 'What is included in the 3 package types?',
    answer:
      'Spiritual packages include VIP temple passes and satvik dining. International packages bundle roundtrip flights, 4–5 star stays, and visa assistance. Domestic packages feature comfortable bus transfers and handpicked resort stays.',
  },
];

export default function FAQ() {
  const [openIndex, setOpenIndex] = useState(null);

  const toggleFaq = (index) => {
    setOpenIndex(openIndex === index ? null : index);
  };

  return (
    <section className="w-full py-14 bg-slate-50 scroll-mt-28 sm:scroll-mt-32" id="faqSection">
      <JsonLd data={buildFaqJsonLd(faqs)} />
      <div className="w-full max-w-[1400px] mx-auto px-4 sm:px-6 lg:px-8 xl:px-12">
        <div className="text-center mb-10">
          <span className="text-xs font-bold text-brand-scarlet uppercase tracking-wider">Clear Answers</span>
          <h2 className="text-2xl md:text-3xl text-slate-900 tracking-tight mt-1 font-serif font-semibold">Frequently Asked Questions</h2>
        </div>
        <div className="space-y-3">
          {faqs.map((faq, index) => (
            <div key={faq.question} className="faq-item bg-white border border-slate-200 rounded-2xl p-5 shadow-sm cursor-pointer transition-all" onClick={() => toggleFaq(index)}>
              <h3 className="font-bold text-slate-900 text-sm md:text-base flex items-center justify-between select-none">
                <span className="">{faq.question}</span>
                <span className="material-symbols-outlined text-brand-scarlet text-[20px] transition-transform duration-200 faq-icon" style={{ transform: openIndex === index ? 'rotate(180deg)' : 'rotate(0deg)' }}>expand_more</span>
              </h3>
              <p className={`text-xs md:text-sm text-slate-600 mt-2 leading-relaxed ${openIndex === index ? '' : 'hidden'}`}>{faq.answer}</p>
            </div>
          ))}
        </div>
      </div>
    </section>
  );
}
