'use client';

import React, { useState, useEffect, Suspense } from 'react';
import Link from 'next/link';
import { useSearchParams, useRouter } from 'next/navigation';
import Header from '@/components/site/Header';
import Footer from '@/components/site/Footer';
import DatePickerPopover from '@/components/ui/DatePickerPopover';
import { apiFetch } from '@/lib/api';

import { OPERATIONAL_CITIES, getFilteredCities, fetchDynamicCities } from '@/lib/data/citiesData';

function getDefaultTomorrowLabel() {
  const now = new Date();
  const utcMs = now.getTime() + now.getTimezoneOffset() * 60000;
  const istTomorrow = new Date(utcMs + 330 * 60000 + 24 * 60 * 60 * 1000);
  const day = istTomorrow.getDate();
  const month = istTomorrow.toLocaleDateString('en-US', { month: 'short' });
  return `Tomorrow, ${day} ${month} ${istTomorrow.getFullYear()}`;
}

function SearchContent() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const initialFrom = searchParams.get('from') || 'Nagpur';
  const initialTo = searchParams.get('to') || 'Pune';
  const initialDate = searchParams.get('date') || getDefaultTomorrowLabel();

  const [buses, setBuses] = useState([]);
  const [loading, setLoading] = useState(true);
  const [selectedTimeSlots, setSelectedTimeSlots] = useState([]);
  const [selectedCategory, setSelectedCategory] = useState('all');
  const [minRating, setMinRating] = useState(0);
  const [sortBy, setSortBy] = useState('cheapest');

  const [fromCity, setFromCity] = useState(initialFrom);
  const [toCity, setToCity] = useState(initialTo);
  const [selectedDate, setSelectedDate] = useState({
    mainText: initialDate,
    subText: 'Scheduled Journey',
  });
  const [passengerCount, setPassengerCount] = useState(() => {
    const p = parseInt(searchParams.get('passengers'));
    return !isNaN(p) && p > 0 ? p : 2;
  });

  const getDayOfWeek = (rawDepDate, fallback) => {
    const candidates = [rawDepDate, selectedDate?.mainText, fallback];
    for (const raw of candidates) {
      if (!raw || typeof raw !== 'string') continue;
      const cleaned = raw.replace(/^(Today|Tomorrow),\s*/i, '').trim();
      const withYear = /\d{4}/.test(cleaned) ? cleaned : `${cleaned} ${new Date().getFullYear()}`;
      const d = new Date(withYear);
      if (!isNaN(d.getTime()) && d.getFullYear() > 2020) {
        return d.toLocaleDateString('en-IN', { weekday: 'long' });
      }
      const days = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
      const found = days.find(day => raw.toLowerCase().includes(day.toLowerCase()));
      if (found) return found;
    }
    return new Date().toLocaleDateString('en-IN', { weekday: 'long' });
  };

  const fetchBuses = async (queryFrom = fromCity, queryTo = toCity, queryDate = selectedDate?.mainText) => {
    setLoading(true);
    setBuses([]);
    try {
      const dateParam = queryDate ? `&date=${encodeURIComponent(queryDate)}` : '';
      const res = await apiFetch(`/api/buses/search?from=${encodeURIComponent(queryFrom)}&to=${encodeURIComponent(queryTo)}${dateParam}`);
      if (res.ok) {
        const data = await res.json();
        const items = Array.isArray(data) ? data : data.data || [];
        setBuses(items);
      } else {
        setBuses([]);
      }
    } catch (err) {
      console.error('Failed to fetch buses from API:', err);
      setBuses([]);
    } finally {
      setLoading(false);
    }
  };

  React.useEffect(() => {
    fetchBuses(initialFrom, initialTo, initialDate);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [initialFrom, initialTo, initialDate]);

  const [isFromOpen, setIsFromOpen] = useState(false);
  const [isToOpen, setIsToOpen] = useState(false);
  const [fromSearchQuery, setFromSearchQuery] = useState('');
  const [toSearchQuery, setToSearchQuery] = useState('');
  const [isDatePickerOpen, setIsDatePickerOpen] = useState(false);
  const [isPassengerOpen, setIsPassengerOpen] = useState(false);
  const [toastMessage, setToastMessage] = useState('');
  const [isMobileFilterOpen, setIsMobileFilterOpen] = useState(false);
  const [isMobileSearchExpanded, setIsMobileSearchExpanded] = useState(false);

  const [citiesList, setCitiesList] = useState(OPERATIONAL_CITIES);

  useEffect(() => {
    let active = true;
    fetchDynamicCities().then((list) => {
      if (active && Array.isArray(list) && list.length > 0) {
        setCitiesList(list);
      }
    });
    return () => { active = false; };
  }, []);

  const searchFromCities = getFilteredCities(fromSearchQuery, '', citiesList);
  const searchToCities = getFilteredCities(toSearchQuery, fromCity, citiesList);

  const activeFiltersCount =
    selectedTimeSlots.length +
    (selectedCategory !== 'all' ? 1 : 0) +
    (minRating > 0 ? 1 : 0);

  const triggerToast = (msg) => {
    setToastMessage(msg);
    setTimeout(() => setToastMessage(''), 3000);
  };

  // Instant live sync of search parameters into URL without needing "Update Search"
  const syncSearchLive = (nextFrom = fromCity, nextTo = toCity, nextDateText = selectedDate?.mainText, nextPax = passengerCount) => {
    const params = new URLSearchParams();
    if (nextFrom) params.set('from', nextFrom);
    if (nextTo) params.set('to', nextTo);
    if (nextDateText) params.set('date', nextDateText);
    params.set('passengers', nextPax.toString());
    const newUri = `/search?${params.toString()}`;
    router.replace(newUri, { scroll: false });
    triggerToast('Search updated');
  };

  const handleSwapCities = () => {
    const newFrom = toCity;
    const newTo = fromCity;
    setFromCity(newFrom);
    setToCity(newTo);
    fetchBuses(newFrom, newTo, selectedDate?.mainText);
    syncSearchLive(newFrom, newTo, selectedDate?.mainText, passengerCount);
  };

  const handleDateSelect = (dateResult) => {
    setSelectedDate({
      mainText: dateResult.mainText,
      subText: dateResult.subText,
    });
    fetchBuses(fromCity, toCity, dateResult.mainText);
    syncSearchLive(fromCity, toCity, dateResult.mainText, passengerCount);
  };

  const handlePassengerSelect = (count) => {
    setPassengerCount(count);
    setIsPassengerOpen(false);
    syncSearchLive(fromCity, toCity, selectedDate?.mainText, count);
  };

  const handleFromCitySelect = (city) => {
    setFromCity(city);
    setFromSearchQuery('');
    setIsFromOpen(false);
    fetchBuses(city, toCity, selectedDate?.mainText);
    syncSearchLive(city, toCity, selectedDate?.mainText, passengerCount);
  };

  const handleToCitySelect = (city) => {
    setToCity(city);
    setToSearchQuery('');
    setIsToOpen(false);
    fetchBuses(fromCity, city, selectedDate?.mainText);
    syncSearchLive(fromCity, city, selectedDate?.mainText, passengerCount);
  };

  const handleUpdateSearch = () => {
    closeAllDropdowns();
    setIsMobileSearchExpanded(false);
    fetchBuses(fromCity, toCity, selectedDate?.mainText);
    syncSearchLive(fromCity, toCity, selectedDate?.mainText, passengerCount);
  };

  const closeAllDropdowns = () => {
    setIsFromOpen(false);
    setIsToOpen(false);
    setIsDatePickerOpen(false);
    setIsPassengerOpen(false);
  };

  const filteredBuses = buses.filter((bus) => {
    if (selectedTimeSlots.length > 0 && !selectedTimeSlots.includes(bus.timeSlot)) {
      return false;
    }
    if (selectedCategory !== 'all' && bus.category !== selectedCategory) {
      return false;
    }
    if (parseFloat(bus.rating) < minRating) {
      return false;
    }
    return true;
  }).sort((a, b) => {
    if (sortBy === 'cheapest') return a.price - b.price;
    if (sortBy === 'rating') return parseFloat(b.rating) - parseFloat(a.rating);
    if (sortBy === 'departure') return a.depTime.localeCompare(b.depTime);
    return 0;
  });

  const toggleTimeSlot = (slot) => {
    if (selectedTimeSlots.includes(slot)) {
      setSelectedTimeSlots(selectedTimeSlots.filter(s => s !== slot));
    } else {
      setSelectedTimeSlots([...selectedTimeSlots, slot]);
    }
  };

  return (
    <div className="min-h-screen flex flex-col bg-slate-50 text-slate-800 font-sans antialiased">
      <Header />

      <div className="bg-white border-b border-slate-200/90 shadow-sm py-3 sm:py-4 px-4 sm:px-6 lg:px-8 sticky top-16 sm:top-18 lg:top-20 z-30">
        <div className="max-w-7xl mx-auto flex flex-col gap-3">
          {/* Compact Mobile Summary Row (< lg) */}
          <div className="flex lg:hidden items-center justify-between gap-2">
            <button
              type="button"
              onClick={() => setIsMobileSearchExpanded(!isMobileSearchExpanded)}
              className="flex items-center gap-2.5 text-left min-w-0 flex-1 py-0.5 group"
            >
              <div className="w-8 h-8 rounded-xl bg-red-50 text-brand-scarlet flex items-center justify-center shrink-0 group-hover:scale-105 transition-transform">
                <span className="material-symbols-outlined text-[18px]">directions_bus</span>
              </div>
              <div className="min-w-0 flex-1">
                <div className="flex items-center gap-1.5 text-xs font-bold text-slate-900 truncate">
                  <span className="truncate">{fromCity}</span>
                  <span className="text-brand-scarlet shrink-0 font-normal">➔</span>
                  <span className="truncate">{toCity}</span>
                </div>
                <div className="text-[11px] text-slate-500 truncate flex items-center gap-1">
                  <span className="truncate">{selectedDate.mainText.replace(/\s+\d{4}$/, '')}</span>
                  <span className="shrink-0">•</span>
                  <span className="shrink-0 sm:hidden">{passengerCount} Pax</span>
                  <span className="shrink-0 hidden sm:inline">{passengerCount} {passengerCount === 1 ? 'Passenger' : 'Passengers'}</span>
                </div>
              </div>
              <span className={`material-symbols-outlined text-[18px] text-slate-400 transition-transform ${isMobileSearchExpanded ? 'rotate-180' : ''}`}>
                expand_more
              </span>
            </button>

            <div className="flex items-center gap-2 shrink-0">
              {toastMessage && (
                <span className="text-[10px] font-extrabold text-emerald-700 bg-emerald-50 px-2 py-1 rounded-lg border border-emerald-200 animate-fadeIn">
                  ✓ Updated
                </span>
              )}
              <button
                type="button"
                onClick={() => setIsMobileSearchExpanded(!isMobileSearchExpanded)}
                className="flex items-center gap-1 px-3 py-1.5 rounded-xl border border-slate-200 bg-slate-50 hover:bg-red-50 hover:border-brand-scarlet text-xs font-bold text-slate-700 hover:text-brand-scarlet transition-colors"
              >
                <span className="material-symbols-outlined text-[14px]">
                  {isMobileSearchExpanded ? 'close' : 'edit'}
                </span>
                <span>{isMobileSearchExpanded ? 'Close' : 'Modify'}</span>
              </button>
            </div>
          </div>

          {/* Full Search Bar (Collapsible on mobile, always visible on desktop) */}
          <div
            className={`${
              isMobileSearchExpanded ? 'flex' : 'hidden'
            } lg:flex flex-col lg:flex-row lg:items-center justify-between gap-3 pt-3 lg:pt-0 border-t lg:border-t-0 border-slate-100`}
          >
            <div className="flex flex-wrap items-center gap-2 sm:gap-3 relative">
              <div className="relative">
                <button
                  type="button"
                  onClick={() => {
                    closeAllDropdowns();
                    setIsFromOpen(!isFromOpen);
                    setFromSearchQuery('');
                  }}
                  className="flex items-center gap-2 bg-slate-50 hover:bg-red-50/50 px-3.5 py-2 rounded-2xl border border-slate-200 hover:border-brand-scarlet text-xs font-bold transition-all cursor-pointer shadow-sm active:scale-95"
                >
                  <span className="material-symbols-outlined text-brand-scarlet text-[18px]">departure_board</span>
                  <span>From: <strong className="text-slate-900">{fromCity}</strong></span>
                  <span className="material-symbols-outlined text-[16px] text-slate-400">expand_more</span>
                </button>

                {isFromOpen && (
                  <div className="absolute top-full left-0 mt-2 w-72 sm:w-80 bg-white rounded-2xl shadow-2xl border border-slate-200 p-2 z-50 animate-fadeIn">
                    <div className="text-[10px] font-extrabold uppercase tracking-wider text-slate-400 px-3 py-1 flex items-center justify-between">
                      <span>Select Departure City</span>
                      <span className="text-brand-scarlet font-bold">{searchFromCities.length} available</span>
                    </div>

                    {/* Quick Search Input */}
                    <div className="p-2 border-b border-slate-100 flex items-center gap-2 bg-slate-50 rounded-xl my-1">
                      <span className="material-symbols-outlined text-[16px] text-slate-400">search</span>
                      <input
                        type="text"
                        value={fromSearchQuery}
                        onChange={(e) => setFromSearchQuery(e.target.value)}
                        placeholder="Search departure city or state..."
                        className="w-full text-xs font-semibold bg-transparent border-0 outline-none p-0 focus:ring-0 text-slate-800 placeholder-slate-400"
                        autoFocus
                      />
                      {fromSearchQuery && (
                        <button
                          type="button"
                          onClick={() => setFromSearchQuery('')}
                          className="w-4 h-4 rounded-full bg-slate-200 hover:bg-slate-300 text-slate-600 flex items-center justify-center text-[10px] shrink-0 transition-colors"
                        >
                          ✕
                        </button>
                      )}
                    </div>

                    <div className="max-h-56 overflow-y-auto py-1 space-y-1">
                      {searchFromCities.length > 0 ? (
                        searchFromCities.map((item) => (
                          <button
                            key={item.city}
                            type="button"
                            onClick={() => handleFromCitySelect(item.city)}
                            className={`w-full text-left px-3 py-2 rounded-xl text-xs font-bold transition-all flex items-center justify-between ${
                              fromCity.toLowerCase() === item.city.toLowerCase()
                                ? 'bg-red-50 text-brand-scarlet font-black border border-red-100'
                                : 'text-slate-700 hover:bg-slate-100'
                            }`}
                          >
                            <div className="flex items-center gap-2 min-w-0">
                              <span className="material-symbols-outlined text-brand-scarlet text-[16px]">location_on</span>
                              <div className="min-w-0">
                                <span className="block text-xs leading-tight truncate">{item.city}</span>
                                <span className="text-[10px] text-slate-400 font-normal">{item.state}</span>
                              </div>
                            </div>
                            <div className="flex items-center gap-1.5 shrink-0">
                              <span className="text-[9px] px-1.5 py-0.5 rounded bg-slate-100 text-slate-600 font-medium">
                                {item.tag}
                              </span>
                              {fromCity.toLowerCase() === item.city.toLowerCase() && (
                                <span className="text-brand-scarlet font-bold">✓</span>
                              )}
                            </div>
                          </button>
                        ))
                      ) : (
                        <div className="p-3 text-center text-xs text-slate-500">
                          <p className="font-semibold text-slate-700">No cities found matching &quot;{fromSearchQuery}&quot;</p>
                          <p className="text-[10px] text-slate-400 mt-0.5">Popular departure cities:</p>
                          <div className="flex flex-wrap gap-1.5 justify-center mt-2">
                            {citiesList.slice(0, 5).map((c) => (
                              <button
                                key={c.city}
                                type="button"
                                onClick={() => handleFromCitySelect(c.city)}
                                className="px-2 py-1 rounded-lg bg-slate-100 hover:bg-red-50 hover:text-brand-scarlet text-[11px] font-bold text-slate-700 transition-colors"
                              >
                                {c.city}
                              </button>
                            ))}
                          </div>
                        </div>
                      )}
                    </div>
                  </div>
                )}
              </div>

              <button
                type="button"
                onClick={handleSwapCities}
                className="w-8 h-8 rounded-full bg-slate-100 hover:bg-red-50 border border-slate-200 text-brand-scarlet flex items-center justify-center transition-all hover:scale-110 cursor-pointer shadow-sm"
                title="Swap Departure & Destination"
              >
                <span className="material-symbols-outlined text-[16px]">swap_horiz</span>
              </button>

              <div className="relative">
                <button
                  type="button"
                  onClick={() => {
                    closeAllDropdowns();
                    setIsToOpen(!isToOpen);
                    setToSearchQuery('');
                  }}
                  className="flex items-center gap-2 bg-slate-50 hover:bg-red-50/50 px-3.5 py-2 rounded-2xl border border-slate-200 hover:border-brand-scarlet text-xs font-bold transition-all cursor-pointer shadow-sm active:scale-95"
                >
                  <span className="material-symbols-outlined text-brand-scarlet text-[18px]">pin_drop</span>
                  <span>To: <strong className="text-slate-900">{toCity}</strong></span>
                  <span className="material-symbols-outlined text-[16px] text-slate-400">expand_more</span>
                </button>

                {isToOpen && (
                  <div className="absolute top-full left-0 mt-2 w-72 sm:w-80 bg-white rounded-2xl shadow-2xl border border-slate-200 p-2 z-50 animate-fadeIn">
                    <div className="text-[10px] font-extrabold uppercase tracking-wider text-slate-400 px-3 py-1 flex items-center justify-between">
                      <span>Select Destination City</span>
                      <span className="text-brand-scarlet font-bold">{searchToCities.length} available</span>
                    </div>

                    {/* Quick Search Input */}
                    <div className="p-2 border-b border-slate-100 flex items-center gap-2 bg-slate-50 rounded-xl my-1">
                      <span className="material-symbols-outlined text-[16px] text-slate-400">search</span>
                      <input
                        type="text"
                        value={toSearchQuery}
                        onChange={(e) => setToSearchQuery(e.target.value)}
                        placeholder="Search destination city or state..."
                        className="w-full text-xs font-semibold bg-transparent border-0 outline-none p-0 focus:ring-0 text-slate-800 placeholder-slate-400"
                        autoFocus
                      />
                      {toSearchQuery && (
                        <button
                          type="button"
                          onClick={() => setToSearchQuery('')}
                          className="w-4 h-4 rounded-full bg-slate-200 hover:bg-slate-300 text-slate-600 flex items-center justify-center text-[10px] shrink-0 transition-colors"
                        >
                          ✕
                        </button>
                      )}
                    </div>

                    <div className="max-h-56 overflow-y-auto py-1 space-y-1">
                      {searchToCities.length > 0 ? (
                        searchToCities.map((item) => {
                          const isSelected = toCity.toLowerCase() === item.city.toLowerCase();
                          const isDirectRoute =
                            fromCity &&
                            citiesList.find(
                              (c) => c.city.toLowerCase() === fromCity.toLowerCase().trim()
                            )?.connectsTo?.some(
                              (d) => d.toLowerCase() === item.city.toLowerCase()
                            );

                          return (
                            <button
                              key={item.city}
                              type="button"
                              onClick={() => handleToCitySelect(item.city)}
                              className={`w-full text-left px-3 py-2 rounded-xl text-xs font-bold transition-all flex items-center justify-between ${
                                isSelected
                                  ? 'bg-red-50 text-brand-scarlet font-black border border-red-100'
                                  : 'text-slate-700 hover:bg-slate-100'
                              }`}
                            >
                              <div className="flex items-center gap-2 min-w-0">
                                <span className={`material-symbols-outlined text-[16px] shrink-0 ${isDirectRoute ? 'text-emerald-600' : 'text-slate-400'}`}>
                                  {isDirectRoute ? 'verified' : 'pin_drop'}
                                </span>
                                <div className="min-w-0">
                                  <div className="flex items-center gap-1.5">
                                    <span className="text-xs leading-tight truncate">{item.city}</span>
                                    {isDirectRoute && (
                                      <span className="text-[9px] px-1 py-0.2 bg-emerald-50 text-emerald-700 rounded font-semibold border border-emerald-200">
                                        Direct
                                      </span>
                                    )}
                                  </div>
                                  <span className="text-[10px] text-slate-400 font-normal">{item.state}</span>
                                </div>
                              </div>
                              <div className="flex items-center gap-1.5 shrink-0">
                                <span className="text-[9px] px-1.5 py-0.5 rounded bg-slate-100 text-slate-600 font-medium">
                                  {item.tag}
                                </span>
                                {isSelected && <span className="text-brand-scarlet font-bold">✓</span>}
                              </div>
                            </button>
                          );
                        })
                      ) : (
                        <div className="p-3 text-center text-xs text-slate-500">
                          <p className="font-semibold text-slate-700">No cities found matching &quot;{toSearchQuery}&quot;</p>
                          <p className="text-[10px] text-slate-400 mt-0.5">Popular destination cities:</p>
                          <div className="flex flex-wrap gap-1.5 justify-center mt-2">
                            {citiesList.slice(0, 5).map((c) => (
                              <button
                                key={c.city}
                                type="button"
                                onClick={() => handleToCitySelect(c.city)}
                                className="px-2 py-1 rounded-lg bg-slate-100 hover:bg-red-50 hover:text-brand-scarlet text-[11px] font-bold text-slate-700 transition-colors"
                              >
                                {c.city}
                              </button>
                            ))}
                          </div>
                        </div>
                      )}
                    </div>
                  </div>
                )}
              </div>

              <div className={`relative ${isDatePickerOpen ? 'z-[9999]' : 'z-10'}`}>
                <button
                  type="button"
                  onClick={() => {
                    closeAllDropdowns();
                    setIsDatePickerOpen(!isDatePickerOpen);
                  }}
                  className="flex items-center gap-2 bg-slate-50 hover:bg-red-50/50 px-3.5 py-2 rounded-2xl border border-slate-200 hover:border-brand-scarlet text-xs font-bold transition-all cursor-pointer shadow-sm active:scale-95"
                >
                  <span className="material-symbols-outlined text-brand-scarlet text-[18px]">calendar_month</span>
                  <span>{selectedDate.mainText} <span className="text-slate-400 font-normal">({selectedDate.subText})</span></span>
                  <span className="material-symbols-outlined text-[16px] text-slate-400">expand_more</span>
                </button>

                <DatePickerPopover
                  isOpen={isDatePickerOpen}
                  onClose={() => setIsDatePickerOpen(false)}
                  onSelectDate={handleDateSelect}
                  selectedDate={selectedDate.mainText}
                  themeColor="red"
                  position="bottom"
                />
              </div>

              <div className="relative">
                <button
                  type="button"
                  onClick={() => {
                    closeAllDropdowns();
                    setIsPassengerOpen(!isPassengerOpen);
                  }}
                  className="flex items-center gap-2 bg-slate-50 hover:bg-red-50/50 px-3.5 py-2 rounded-2xl border border-slate-200 hover:border-brand-scarlet text-xs font-bold transition-all cursor-pointer shadow-sm active:scale-95"
                >
                  <span className="material-symbols-outlined text-brand-scarlet text-[18px]">group</span>
                  <span>{passengerCount} {passengerCount === 1 ? 'Passenger' : 'Passengers'}</span>
                  <span className="material-symbols-outlined text-[16px] text-slate-400">expand_more</span>
                </button>

                {isPassengerOpen && (
                  <div className="absolute top-full left-0 mt-2 w-48 bg-white rounded-2xl shadow-xl border border-slate-200 p-2 z-50 animate-fadeIn">
                    <div className="text-[10px] font-extrabold uppercase tracking-wider text-slate-400 px-3 py-1.5 border-b border-slate-100">
                      Select Passenger Count
                    </div>
                    <div className="py-1 space-y-0.5">
                      {[1, 2, 3, 4, 5, 6].map((count) => (
                        <button
                          key={count}
                          type="button"
                          onClick={() => handlePassengerSelect(count)}
                          className={`w-full text-left px-3 py-2 rounded-xl text-xs font-bold transition-colors flex items-center justify-between ${
                            passengerCount === count
                              ? 'bg-red-50 text-brand-scarlet'
                              : 'text-slate-700 hover:bg-slate-100'
                          }`}
                        >
                          <span>{count} {count === 1 ? 'Passenger' : 'Passengers'}</span>
                          {passengerCount === count && <span>✓</span>}
                        </button>
                      ))}
                    </div>
                  </div>
                )}
              </div>
            </div>

            <div className="flex items-center justify-end gap-3 pt-2 lg:pt-0">
              {toastMessage && (
                <span className="hidden lg:inline-flex text-xs font-extrabold text-emerald-700 bg-emerald-50 px-3 py-1.5 rounded-xl border border-emerald-200 animate-fadeIn">
                  ✓ {toastMessage}
                </span>
              )}
              
              <button
                type="button"
                onClick={handleUpdateSearch}
                className="w-full lg:w-auto justify-center inline-flex items-center gap-1.5 px-4 py-2.5 rounded-xl bg-brand-scarlet hover:bg-brand-hover text-white font-bold text-xs transition-all shadow-md active:scale-95 cursor-pointer min-h-[44px] lg:min-h-0"
              >
                <span className="material-symbols-outlined text-[16px]">search</span>
                <span>Update Search</span>
              </button>
            </div>
          </div>
        </div>
      </div>

      <main className="flex-1 max-w-7xl w-full mx-auto px-4 sm:px-6 lg:px-8 py-6 sm:py-8 pb-24 lg:pb-8 grid grid-cols-1 lg:grid-cols-12 gap-6 lg:gap-8">
        <aside className="hidden lg:block lg:col-span-3 space-y-6">
          <div className="bg-white rounded-3xl p-6 border border-slate-200/90 shadow-sm space-y-6">
            <div className="flex items-center justify-between pb-3 border-b border-slate-100">
              <h3 className="text-base font-serif font-bold text-slate-900 flex items-center gap-2">
                <span className="material-symbols-outlined text-[18px] text-brand-scarlet">tune</span>
                <span>Filter Buses</span>
              </h3>
              <button
                onClick={() => {
                  setSelectedTimeSlots([]);
                  setSelectedCategory('all');
                  setMinRating(0);
                }}
                className="text-[11px] font-bold text-slate-400 hover:text-brand-scarlet uppercase tracking-wider"
              >
                Reset All
              </button>
            </div>

            <div className="space-y-3">
              <label className="text-xs font-extrabold uppercase tracking-wider text-slate-500 block">
                Departure Time
              </label>
              <div className="grid grid-cols-2 gap-2 text-xs font-semibold">
                <button
                  onClick={() => toggleTimeSlot('morning')}
                  className={`p-2.5 rounded-xl border text-center transition-all ${
                    selectedTimeSlots.includes('morning')
                      ? 'bg-brand-scarlet text-white border-brand-scarlet shadow-sm'
                      : 'bg-slate-50 text-slate-700 border-slate-200 hover:border-slate-300'
                  }`}
                >
                  ☀️ Morning<br /><span className="text-[10px] opacity-75 font-normal">06:00 - 12:00</span>
                </button>
                <button
                  onClick={() => toggleTimeSlot('afternoon')}
                  className={`p-2.5 rounded-xl border text-center transition-all ${
                    selectedTimeSlots.includes('afternoon')
                      ? 'bg-brand-scarlet text-white border-brand-scarlet shadow-sm'
                      : 'bg-slate-50 text-slate-700 border-slate-200 hover:border-slate-300'
                  }`}
                >
                  🌤️ Afternoon<br /><span className="text-[10px] opacity-75 font-normal">12:00 - 18:00</span>
                </button>
                <button
                  onClick={() => toggleTimeSlot('night')}
                  className={`p-2.5 rounded-xl border text-center transition-all ${
                    selectedTimeSlots.includes('night')
                      ? 'bg-brand-scarlet text-white border-brand-scarlet shadow-sm'
                      : 'bg-slate-50 text-slate-700 border-slate-200 hover:border-slate-300'
                  }`}
                >
                  🌙 Evening/Night<br /><span className="text-[10px] opacity-75 font-normal">18:00 - 24:00</span>
                </button>
              </div>
            </div>

            <div className="space-y-3 pt-4 border-t border-slate-100">
              <label className="text-xs font-extrabold uppercase tracking-wider text-slate-500 block">
                Bus Type
              </label>
              <div className="space-y-2 text-xs font-semibold">
                {[
                  { label: 'All Bus Types', key: 'all' },
                  { label: 'AC Sleeper (2+1)', key: 'sleeper' },
                  { label: 'Volvo Seater (2+2)', key: 'seater' },
                ].map(item => (
                  <button
                    key={item.key}
                    onClick={() => setSelectedCategory(item.key)}
                    className={`w-full py-2 px-3 rounded-xl border text-left flex items-center justify-between transition-all ${
                      selectedCategory === item.key
                        ? 'bg-slate-900 text-white border-slate-900 font-bold'
                        : 'bg-slate-50 text-slate-700 border-slate-200 hover:bg-slate-100'
                    }`}
                  >
                    <span>{item.label}</span>
                    {selectedCategory === item.key && <span>✓</span>}
                  </button>
                ))}
              </div>
            </div>

            <div className="space-y-3 pt-4 border-t border-slate-100">
              <label className="text-xs font-extrabold uppercase tracking-wider text-slate-500 block">
                Operator Rating
              </label>
              <div className="space-y-2 text-xs font-semibold">
                {[
                  { label: 'Any Rating', value: 0 },
                  { label: '4.5★ & Above Top Operators', value: 4.5 },
                  { label: '4.0★ & Above Verified', value: 4.0 },
                ].map(r => (
                  <button
                    key={r.value}
                    onClick={() => setMinRating(r.value)}
                    className={`w-full py-2 px-3 rounded-xl border text-left flex items-center justify-between transition-all ${
                      minRating === r.value
                        ? 'bg-amber-500 text-white border-amber-600 font-bold'
                        : 'bg-slate-50 text-slate-700 border-slate-200 hover:bg-slate-100'
                    }`}
                  >
                    <span>{r.label}</span>
                    {minRating === r.value && <span>★</span>}
                  </button>
                ))}
              </div>
            </div>

            <div className="p-3.5 rounded-2xl bg-emerald-50 border border-emerald-200 text-emerald-900 text-xs font-semibold space-y-1">
              <div className="flex items-center gap-1.5 font-bold text-emerald-800">
                <span className="material-symbols-outlined text-[16px]">verified</span>
                <span>Our Travel Guarantee</span>
              </div>
              <p className="text-[11px] leading-relaxed">
                0% aggregator surcharge markup on all direct fleet tickets with assigned bus plate numbers.
              </p>
            </div>
          </div>
        </aside>

        <section className="lg:col-span-9 space-y-6">
          <div className="bg-white rounded-2xl sm:rounded-3xl p-3.5 sm:p-4 border border-slate-200/90 shadow-sm flex flex-col sm:flex-row sm:items-center justify-between gap-3 sm:gap-4">
            <div className="flex items-center justify-between">
              <div>
                <span className="text-sm sm:text-base font-bold text-slate-900 font-serif">
                  {filteredBuses.length} Buses Available
                </span>
                <span className="text-[11px] sm:text-xs text-slate-500 block">
                  {fromCity} to {toCity} • <strong className="text-brand-scarlet">{getDayOfWeek(null, selectedDate.subText)}</strong>, {selectedDate.mainText}
                </span>
              </div>
              <button
                type="button"
                onClick={() => setIsMobileFilterOpen(true)}
                className="lg:hidden flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-slate-50 hover:bg-red-50 text-slate-800 text-xs font-bold border border-slate-200 transition-colors shadow-xs active:scale-95"
              >
                <span className="material-symbols-outlined text-[16px] text-brand-scarlet">tune</span>
                <span>Filters</span>
                {activeFiltersCount > 0 && (
                  <span className="px-1.5 py-0.5 rounded-full bg-brand-scarlet text-white text-[10px] font-extrabold leading-none">
                    {activeFiltersCount}
                  </span>
                )}
              </button>
            </div>

            <div className="flex items-center gap-1.5 sm:gap-2 overflow-x-auto no-scrollbar pb-1 sm:pb-0">
              <span className="text-[11px] sm:text-xs font-bold text-slate-400 uppercase tracking-wider shrink-0">Sort By:</span>
              {[
                { label: 'Cheapest', key: 'cheapest' },
                { label: 'Top Rated', key: 'rating' },
                { label: 'Departure', key: 'departure' },
              ].map(s => (
                <button
                  key={s.key}
                  type="button"
                  onClick={() => setSortBy(s.key)}
                  className={`px-3 py-1.5 rounded-full text-xs font-extrabold transition-all cursor-pointer shrink-0 ${
                    sortBy === s.key
                      ? 'bg-brand-scarlet text-white shadow-sm'
                      : 'bg-slate-100 text-slate-700 hover:bg-slate-200 border border-slate-200'
                  }`}
                >
                  {s.label}
                </button>
              ))}
            </div>
          </div>

          <div className="space-y-4">
            {loading ? (
              <div className="bg-white rounded-2xl sm:rounded-3xl p-12 sm:p-16 text-center border border-slate-200/90 shadow-sm flex flex-col items-center justify-center space-y-4">
                <div className="w-12 h-12 border-4 border-brand-scarlet border-t-transparent rounded-full animate-spin" />
                <div className="space-y-1">
                  <h3 className="text-base font-bold text-slate-900 font-serif">Searching Live Bus Schedules...</h3>
                  <p className="text-xs text-slate-500">
                    Fetching direct verified routes from <strong className="text-slate-800">{fromCity}</strong> to <strong className="text-slate-800">{toCity}</strong>
                  </p>
                </div>
              </div>
            ) : filteredBuses.length === 0 ? (
              <div className="bg-white rounded-2xl sm:rounded-3xl p-8 sm:p-12 text-center border border-slate-200 shadow-sm space-y-3">
                <span className="material-symbols-outlined text-[48px] text-slate-300">directions_bus</span>
                <h3 className="text-lg font-bold text-slate-800 font-serif">No Buses Match Your Selected Filters</h3>
                <p className="text-xs text-slate-500 max-w-sm mx-auto">
                  Try adjusting your departure time slots or rating filters to see more luxury buses.
                </p>
                <button
                  onClick={() => {
                    setSelectedTimeSlots([]);
                    setSelectedCategory('all');
                    setMinRating(0);
                  }}
                  className="px-5 py-2.5 rounded-xl bg-brand-scarlet text-white font-bold text-xs uppercase tracking-wider shadow-sm"
                >
                  Reset Filters
                </button>
              </div>
            ) : (
              <>
              {filteredBuses.some((b) => b.isSimilarMatch) && (
                <div className="p-4 rounded-2xl bg-amber-50 border border-amber-200 text-amber-900 text-xs font-semibold flex items-start gap-2.5">
                  <span className="material-symbols-outlined text-[18px] text-amber-700 mt-0.5">alt_route</span>
                  <div>
                    <div className="font-bold">No direct buses found for {fromCity} → {toCity} on this date</div>
                    <div className="text-[11px] text-amber-800 mt-0.5">
                      Showing similar buses starting from {fromCity} or arriving at {toCity}.
                    </div>
                  </div>
                </div>
              )}
              {filteredBuses.map((bus) => {
                const dayName = getDayOfWeek(bus.rawDepDate, selectedDate.subText);
                return (
                <div
                  key={bus.id}
                  className="bg-white rounded-2xl sm:rounded-3xl p-4 sm:p-6 border border-slate-200/90 shadow-sm hover:shadow-xl transition-all duration-300 flex flex-col justify-between group relative overflow-hidden"
                >
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-3 sm:pb-4 border-b border-slate-100">
                    <div>
                      <div className="flex items-start sm:items-center justify-between sm:justify-start gap-2 flex-wrap mb-1">
                        <h3 className="text-base sm:text-lg font-bold text-slate-900 group-hover:text-brand-scarlet transition-colors font-serif leading-tight">
                          {bus.operator}
                        </h3>
                        <span className="px-2 py-0.5 rounded-full bg-amber-50 text-amber-800 text-[11px] sm:text-xs font-extrabold border border-amber-200 flex items-center gap-1 shrink-0">
                          <span>★</span> {bus.rating} <span className="text-slate-400 font-normal">({bus.reviews})</span>
                        </span>
                      </div>
                      <div className="flex items-center gap-2 text-xs text-slate-500 flex-wrap">
                        <span>{bus.busType}</span>
                        <span className="hidden sm:inline">•</span>
                        <span className="px-2 py-0.5 rounded-md bg-amber-50 border border-amber-300 font-mono font-extrabold text-amber-950 text-[11px] sm:text-xs shadow-xs tracking-wider flex items-center gap-1">
                          <span className="material-symbols-outlined text-[13px] text-amber-800">directions_bus</span>
                          <span>{bus.busPlate}</span>
                        </span>
                      </div>
                    </div>

                    <div className="flex items-center justify-between sm:block sm:text-right pt-2 sm:pt-0 border-t sm:border-t-0 border-slate-100">
                      <span className="text-[10px] text-emerald-600 font-extrabold uppercase tracking-widest block">
                        0% Aggregator Surcharge
                      </span>
                      <div className="flex items-baseline gap-1">
                        <span className="text-xl sm:text-2xl font-extrabold text-slate-900">₹{bus.price}</span>
                        <span className="text-xs text-slate-400 font-normal">/ seat</span>
                      </div>
                    </div>
                  </div>

                  <div className="py-3 sm:py-4 grid grid-cols-3 md:grid-cols-12 gap-2 sm:gap-4 items-center">
                    <div className="col-span-1 md:col-span-4 text-left">
                      <div className="flex flex-col sm:flex-row sm:items-center gap-1 sm:gap-2">
                        <div className="text-base sm:text-xl font-black text-slate-900 leading-tight">{bus.depTime}</div>
                        <span className="inline-block px-1.5 sm:px-2.5 py-0.5 rounded-full bg-red-50 text-brand-scarlet font-extrabold text-[10px] sm:text-[11px] border border-red-200 w-fit">
                          {dayName}
                        </span>
                      </div>
                      <div className="text-[11px] sm:text-xs font-bold text-slate-700 mt-1 truncate" title={bus.depLocation}>{bus.depLocation}</div>
                      <div className="text-[10px] sm:text-[11px] font-semibold text-slate-500 mt-0.5 truncate hidden sm:block">
                        🗓️ {dayName}, {selectedDate.mainText}
                      </div>
                    </div>

                    <div className="col-span-1 md:col-span-4 text-center px-1 min-w-0">
                      <span className="text-[10px] sm:text-[11px] font-semibold text-slate-400 block">{bus.duration}</span>
                      <div className="flex items-center gap-1 my-1.5">
                        <span className="h-0.5 flex-1 bg-slate-200" />
                        <span className="material-symbols-outlined text-brand-scarlet text-[15px] leading-none shrink-0">
                          directions_bus
                        </span>
                        <span className="h-0.5 flex-1 bg-slate-200" />
                      </div>
                      <span className="text-[9px] sm:text-[10px] font-bold text-emerald-800 bg-emerald-50 px-1.5 py-0.5 rounded truncate block max-w-full">
                        Via {bus.routeVia}
                      </span>
                    </div>

                    <div className="col-span-1 md:col-span-4 text-right">
                      <div className="text-base sm:text-xl font-black text-slate-900 leading-tight">{bus.arrTime}</div>
                      <div className="text-[11px] sm:text-xs font-bold text-slate-700 mt-1 truncate" title={bus.arrLocation}>{bus.arrLocation}</div>
                      <div className="text-[10px] sm:text-[11px] font-semibold text-slate-500 mt-0.5">Arrival</div>
                    </div>
                  </div>

                  <div className="pt-3 sm:pt-4 border-t border-slate-100 flex flex-col sm:flex-row sm:items-center justify-between gap-3 sm:gap-4">
                    <div className="flex flex-wrap items-center gap-1.5 sm:gap-2 text-xs text-slate-500">
                      {bus.amenities.includes('wifi') && (
                        <span className="inline-flex items-center gap-1 px-2 py-0.5 sm:px-2.5 sm:py-1 rounded-lg bg-slate-50 text-slate-700 border border-slate-200 text-[10px] sm:text-[11px] font-semibold">
                          <span className="material-symbols-outlined text-[13px] sm:text-[14px] text-blue-600">wifi</span> Wi-Fi
                        </span>
                      )}
                      {bus.amenities.includes('blanket') && (
                        <span className="inline-flex items-center gap-1 px-2 py-0.5 sm:px-2.5 sm:py-1 rounded-lg bg-slate-50 text-slate-700 border border-slate-200 text-[10px] sm:text-[11px] font-semibold">
                          <span className="material-symbols-outlined text-[13px] sm:text-[14px] text-purple-600">bed</span> Blanket
                        </span>
                      )}
                      {bus.amenities.includes('charging') && (
                        <span className="inline-flex items-center gap-1 px-2 py-0.5 sm:px-2.5 sm:py-1 rounded-lg bg-slate-50 text-slate-700 border border-slate-200 text-[10px] sm:text-[11px] font-semibold">
                          <span className="material-symbols-outlined text-[13px] sm:text-[14px] text-amber-600">power</span> USB
                        </span>
                      )}
                      {bus.amenities.includes('water') && (
                        <span className="inline-flex items-center gap-1 px-2 py-0.5 sm:px-2.5 sm:py-1 rounded-lg bg-slate-50 text-slate-700 border border-slate-200 text-[10px] sm:text-[11px] font-semibold">
                          <span className="material-symbols-outlined text-[13px] sm:text-[14px] text-cyan-600">water_drop</span> Water
                        </span>
                      )}
                    </div>

                    <div className="flex items-center justify-between sm:justify-end gap-3 w-full sm:w-auto pt-2 sm:pt-0 border-t sm:border-t-0 border-slate-100">
                      <span className="text-xs font-extrabold text-red-600 bg-red-50 px-2.5 py-1 rounded-md border border-red-200 shrink-0">
                        {bus.seatsLeft} Seats Left
                      </span>
                      {String(bus.id).startsWith('trip_proc_') || String(bus.id).startsWith('bus_proc_') ? (
                        <a
                          href="tel:+918208024895"
                          className="flex-1 sm:flex-none justify-center px-4 py-2.5 rounded-xl bg-slate-800 hover:bg-slate-900 text-white font-bold text-xs uppercase tracking-wider transition-all shadow-sm flex items-center gap-1.5 min-h-[44px]"
                        >
                          <span className="material-symbols-outlined text-[16px]">call</span>
                          <span>Preview — Call to Book</span>
                        </a>
                      ) : (
                        <Link
                          href={`/select-seats?busId=${bus.id}&tripId=${bus.id}&operator=${encodeURIComponent(bus.operator)}&busPlate=${encodeURIComponent(bus.busPlate)}&busType=${encodeURIComponent(bus.busType)}&price=${bus.price}&category=${bus.category}&from=${encodeURIComponent(bus.depLocation || fromCity)}&to=${encodeURIComponent(bus.arrLocation || toCity)}&date=${encodeURIComponent(selectedDate.mainText)}&depTime=${encodeURIComponent(bus.depTime)}&arrTime=${encodeURIComponent(bus.arrTime)}&depLocation=${encodeURIComponent(bus.depLocation)}&arrLocation=${encodeURIComponent(bus.arrLocation)}&passengers=${passengerCount}`}
                          className="flex-1 sm:flex-none justify-center px-5 py-2.5 rounded-xl bg-brand-scarlet hover:bg-brand-hover text-white font-bold text-xs uppercase tracking-wider transition-all shadow-md flex items-center gap-1.5 active:scale-95 min-h-[44px]"
                        >
                          <span>SELECT SEATS</span>
                          <span className="material-symbols-outlined text-[16px]">arrow_forward</span>
                        </Link>
                      )}
                    </div>
                  </div>
                </div>
              );
            })}
            </>
            )}
          </div>
        </section>
      </main>

      {/* Floating Mobile Filter & Sort Bar */}
      <div className="fixed bottom-4 inset-x-0 z-40 lg:hidden flex justify-center px-4 pointer-events-none">
        <div className="pointer-events-auto flex items-center gap-2 bg-slate-900/95 backdrop-blur-md text-white px-4 py-2 rounded-full shadow-2xl border border-slate-700/60 max-w-sm">
          <button
            type="button"
            onClick={() => setIsMobileFilterOpen(true)}
            className="flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs font-bold hover:text-amber-400 transition-colors"
          >
            <span className="material-symbols-outlined text-[16px] text-amber-400">tune</span>
            <span>⚡ Filters &amp; Sort</span>
            {activeFiltersCount > 0 && (
              <span className="px-1.5 py-0.5 rounded-full bg-brand-scarlet text-white text-[10px] font-black leading-none">
                {activeFiltersCount}
              </span>
            )}
          </button>
          <div className="w-px h-4 bg-slate-700" />
          <button
            type="button"
            onClick={() => setIsMobileFilterOpen(true)}
            className="flex items-center gap-1 px-2.5 py-1 text-xs font-semibold text-slate-300 hover:text-white"
          >
            <span className="text-[10px] text-slate-400 uppercase font-bold">Sort:</span>
            <span className="capitalize font-bold text-amber-400">{sortBy}</span>
            <span className="material-symbols-outlined text-[14px]">expand_more</span>
          </button>
        </div>
      </div>

      {/* Mobile Filter Drawer / Bottom Sheet */}
      {isMobileFilterOpen && (
        <div className="fixed inset-0 z-50 lg:hidden">
          <div
            className="fixed inset-0 bg-slate-900/60 backdrop-blur-xs transition-opacity"
            onClick={() => setIsMobileFilterOpen(false)}
          />
          <div className="fixed inset-x-0 bottom-0 max-h-[85vh] bg-white rounded-t-3xl shadow-2xl flex flex-col z-50 animate-fadeIn">
            <div className="pt-3 pb-1 flex justify-center">
              <div className="w-12 h-1.5 bg-slate-200 rounded-full" />
            </div>
            <div className="px-5 py-3 border-b border-slate-100 flex items-center justify-between">
              <div className="flex items-center gap-2">
                <span className="material-symbols-outlined text-[20px] text-brand-scarlet">tune</span>
                <h3 className="text-base font-serif font-bold text-slate-900">
                  Filters &amp; Sort
                </h3>
                {activeFiltersCount > 0 && (
                  <span className="px-2 py-0.5 rounded-full bg-brand-scarlet text-white text-[10px] font-extrabold">
                    {activeFiltersCount} Active
                  </span>
                )}
              </div>
              <div className="flex items-center gap-3">
                <button
                  type="button"
                  onClick={() => {
                    setSelectedTimeSlots([]);
                    setSelectedCategory('all');
                    setMinRating(0);
                  }}
                  className="text-xs font-bold text-slate-400 hover:text-brand-scarlet uppercase tracking-wider"
                >
                  Reset All
                </button>
                <button
                  type="button"
                  onClick={() => setIsMobileFilterOpen(false)}
                  className="w-8 h-8 rounded-full bg-slate-100 hover:bg-slate-200 flex items-center justify-center text-slate-500"
                >
                  <span className="material-symbols-outlined text-[18px]">close</span>
                </button>
              </div>
            </div>

            <div className="flex-1 overflow-y-auto p-5 space-y-6">
              {/* Sort Options */}
              <div className="space-y-2.5">
                <label className="text-xs font-extrabold uppercase tracking-wider text-slate-500 block">
                  Sort Buses By
                </label>
                <div className="grid grid-cols-3 gap-2">
                  {[
                    { label: 'Cheapest', key: 'cheapest', icon: 'payments' },
                    { label: 'Top Rated', key: 'rating', icon: 'star' },
                    { label: 'Departure', key: 'departure', icon: 'schedule' },
                  ].map(s => (
                    <button
                      key={s.key}
                      type="button"
                      onClick={() => setSortBy(s.key)}
                      className={`p-2.5 rounded-xl border text-center transition-all flex flex-col items-center justify-center gap-1 ${
                        sortBy === s.key
                          ? 'bg-brand-scarlet text-white border-brand-scarlet shadow-sm font-bold'
                          : 'bg-slate-50 text-slate-700 border-slate-200 hover:border-slate-300 font-semibold'
                      }`}
                    >
                      <span className="material-symbols-outlined text-[18px]">{s.icon}</span>
                      <span className="text-xs">{s.label}</span>
                    </button>
                  ))}
                </div>
              </div>

              {/* Departure Time */}
              <div className="space-y-3 pt-4 border-t border-slate-100">
                <label className="text-xs font-extrabold uppercase tracking-wider text-slate-500 block">
                  Departure Time
                </label>
                <div className="grid grid-cols-3 gap-2 text-xs font-semibold">
                  <button
                    type="button"
                    onClick={() => toggleTimeSlot('morning')}
                    className={`p-2.5 rounded-xl border text-center transition-all ${
                      selectedTimeSlots.includes('morning')
                        ? 'bg-brand-scarlet text-white border-brand-scarlet shadow-sm'
                        : 'bg-slate-50 text-slate-700 border-slate-200'
                    }`}
                  >
                    ☀️ Morning<br /><span className="text-[10px] opacity-75 font-normal">06:00 - 12:00</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => toggleTimeSlot('afternoon')}
                    className={`p-2.5 rounded-xl border text-center transition-all ${
                      selectedTimeSlots.includes('afternoon')
                        ? 'bg-brand-scarlet text-white border-brand-scarlet shadow-sm'
                        : 'bg-slate-50 text-slate-700 border-slate-200'
                    }`}
                  >
                    🌤️ Afternoon<br /><span className="text-[10px] opacity-75 font-normal">12:00 - 18:00</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => toggleTimeSlot('night')}
                    className={`p-2.5 rounded-xl border text-center transition-all ${
                      selectedTimeSlots.includes('night')
                        ? 'bg-brand-scarlet text-white border-brand-scarlet shadow-sm'
                        : 'bg-slate-50 text-slate-700 border-slate-200'
                    }`}
                  >
                    🌙 Night<br /><span className="text-[10px] opacity-75 font-normal">18:00 - 24:00</span>
                  </button>
                </div>
              </div>

              {/* Bus Type */}
              <div className="space-y-3 pt-4 border-t border-slate-100">
                <label className="text-xs font-extrabold uppercase tracking-wider text-slate-500 block">
                  Bus Type
                </label>
                <div className="space-y-2 text-xs font-semibold">
                  {[
                    { label: 'All Bus Types', key: 'all' },
                    { label: 'AC Sleeper (2+1)', key: 'sleeper' },
                    { label: 'Volvo Seater (2+2)', key: 'seater' },
                  ].map(item => (
                    <button
                      key={item.key}
                      type="button"
                      onClick={() => setSelectedCategory(item.key)}
                      className={`w-full py-2.5 px-3 rounded-xl border text-left flex items-center justify-between transition-all ${
                        selectedCategory === item.key
                          ? 'bg-slate-900 text-white border-slate-900 font-bold'
                          : 'bg-slate-50 text-slate-700 border-slate-200 hover:bg-slate-100'
                      }`}
                    >
                      <span>{item.label}</span>
                      {selectedCategory === item.key && <span>✓</span>}
                    </button>
                  ))}
                </div>
              </div>

              {/* Operator Rating */}
              <div className="space-y-3 pt-4 border-t border-slate-100">
                <label className="text-xs font-extrabold uppercase tracking-wider text-slate-500 block">
                  Operator Rating
                </label>
                <div className="space-y-2 text-xs font-semibold">
                  {[
                    { label: 'Any Rating', value: 0 },
                    { label: '4.5★ & Above Top Operators', value: 4.5 },
                    { label: '4.0★ & Above Verified', value: 4.0 },
                  ].map(r => (
                    <button
                      key={r.value}
                      type="button"
                      onClick={() => setMinRating(r.value)}
                      className={`w-full py-2.5 px-3 rounded-xl border text-left flex items-center justify-between transition-all ${
                        minRating === r.value
                          ? 'bg-amber-500 text-white border-amber-600 font-bold'
                          : 'bg-slate-50 text-slate-700 border-slate-200 hover:bg-slate-100'
                      }`}
                    >
                      <span>{r.label}</span>
                      {minRating === r.value && <span>★</span>}
                    </button>
                  ))}
                </div>
              </div>

              <div className="p-3.5 rounded-2xl bg-emerald-50 border border-emerald-200 text-emerald-900 text-xs font-semibold space-y-1">
                <div className="flex items-center gap-1.5 font-bold text-emerald-800">
                  <span className="material-symbols-outlined text-[16px]">verified</span>
                  <span>Our Travel Guarantee</span>
                </div>
                <p className="text-[11px] leading-relaxed">
                  0% aggregator surcharge markup on all direct fleet tickets with assigned bus plate numbers.
                </p>
              </div>
            </div>

            <div className="p-4 bg-white border-t border-slate-100 flex items-center gap-3">
              <button
                type="button"
                onClick={() => setIsMobileFilterOpen(false)}
                className="w-full py-3 rounded-xl bg-brand-scarlet hover:bg-brand-hover text-white font-bold text-sm uppercase tracking-wider transition-all shadow-md active:scale-95 text-center min-h-[48px] flex items-center justify-center gap-2"
              >
                <span>Apply Filters</span>
                <span>({filteredBuses.length} Buses)</span>
              </button>
            </div>
          </div>
        </div>
      )}

      <Footer />
    </div>
  );
}

export default function SearchPage() {
  return (
    <Suspense
      fallback={
        <div className="min-h-screen bg-slate-50 flex items-center justify-center">
          <div className="text-center space-y-3">
            <div className="w-10 h-10 border-4 border-brand-scarlet border-t-transparent rounded-full animate-spin mx-auto"></div>
            <p className="text-sm font-bold text-slate-700">Loading Available Buses...</p>
          </div>
        </div>
      }
    >
      <SearchContent />
    </Suspense>
  );
}
