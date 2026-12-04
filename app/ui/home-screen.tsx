"use client";

import { CalendarDays, Check, ChevronDown, MapPin, Search, Ticket, UserRound } from "lucide-react";
import { useCallback, useEffect, useMemo, useRef, useState, type KeyboardEvent } from "react";
import { eventArtwork } from "./event-artwork";

type EventItem = {
  id: string;
  slug: string;
  title: string;
  venue_name: string;
  city: string;
  starts_at: number;
  category?: string | null;
  poster_url?: string | null;
  min_price_minor: number | null;
  currency: string;
  available_count: number;
  preview_only: number;
};

const cities = ["All cities", "Bengaluru", "Chennai", "Delhi NCR", "Hyderabad", "Mumbai", "Pune"];

function formatPrice(amount: number, currency: string) {
  return new Intl.NumberFormat("en-IN", { style: "currency", currency, maximumFractionDigits: 0 }).format(amount / 100);
}

function formatShowDate(value: number) {
  const date = new Date(value * 1000);
  return new Intl.DateTimeFormat("en-IN", { timeZone: "Asia/Kolkata", weekday: "short", day: "numeric", month: "short", hour: "numeric", minute: "2-digit" }).format(date);
}

function showDateKey(value: number) {
  return new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Kolkata", year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date(value * 1000));
}

export default function HomeScreen() {
  const [city, setCity] = useState("Bengaluru");
  const [date, setDate] = useState("");
  const [cityReady, setCityReady] = useState(false);
  const [search, setSearch] = useState("");
  const [cityPickerOpen, setCityPickerOpen] = useState(false);
  const [cityQuery, setCityQuery] = useState("");
  const [activeCityIndex, setActiveCityIndex] = useState(0);
  const [events, setEvents] = useState<EventItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState(false);
  const [reload, setReload] = useState(0);
  const [failedPosters, setFailedPosters] = useState<Record<string, boolean>>({});
  const cityPickerRef = useRef<HTMLDivElement>(null);
  const cityTriggerRef = useRef<HTMLButtonElement>(null);
  const citySearchRef = useRef<HTMLInputElement>(null);

  const matchingCities = useMemo(() => {
    const normalizedQuery = cityQuery.trim().toLowerCase();
    return normalizedQuery ? cities.filter((name) => name.toLowerCase().includes(normalizedQuery)) : cities;
  }, [cityQuery]);

  const closeCityPicker = useCallback((returnFocus = false) => {
    setCityPickerOpen(false);
    setCityQuery("");
    if (returnFocus) requestAnimationFrame(() => cityTriggerRef.current?.focus());
  }, []);

  function chooseCity(name: string) {
    setCity(name);
    closeCityPicker(true);
  }

  function openCityPicker() {
    setCityQuery("");
    setActiveCityIndex(Math.max(0, cities.indexOf(city)));
    setCityPickerOpen(true);
  }

  function handleCitySearchKeyDown(event: KeyboardEvent<HTMLInputElement>) {
    if (event.key === "Escape") {
      event.preventDefault();
      closeCityPicker(true);
      return;
    }
    if (event.key === "Tab") {
      closeCityPicker();
      return;
    }
    if (event.key === "ArrowDown") {
      event.preventDefault();
      setActiveCityIndex((index) => Math.min(index + 1, matchingCities.length - 1));
      return;
    }
    if (event.key === "ArrowUp") {
      event.preventDefault();
      setActiveCityIndex((index) => Math.max(index - 1, 0));
      return;
    }
    if (event.key === "Home" && matchingCities.length) {
      event.preventDefault();
      setActiveCityIndex(0);
      return;
    }
    if (event.key === "End" && matchingCities.length) {
      event.preventDefault();
      setActiveCityIndex(matchingCities.length - 1);
      return;
    }
    if (event.key === "Enter" && matchingCities[activeCityIndex]) {
      event.preventDefault();
      chooseCity(matchingCities[activeCityIndex]);
    }
  }

  useEffect(() => {
    if (!cityPickerOpen) return;
    const onPointerDown = (event: PointerEvent) => {
      if (!cityPickerRef.current?.contains(event.target as Node)) closeCityPicker();
    };
    document.addEventListener("pointerdown", onPointerDown);
    requestAnimationFrame(() => citySearchRef.current?.focus());
    return () => document.removeEventListener("pointerdown", onPointerDown);
  }, [cityPickerOpen, closeCityPicker]);

  useEffect(() => {
    setActiveCityIndex(0);
  }, [cityQuery]);

  useEffect(() => {
    const saved = window.localStorage.getItem("bookmyseat-city");
    if (saved && cities.includes(saved)) setCity(saved);
    setCityReady(true);
  }, []);

  useEffect(() => {
    if (cityReady) window.localStorage.setItem("bookmyseat-city", city);
  }, [city, cityReady]);

  useEffect(() => {
    if (!cityReady) return;
    const controller = new AbortController();
    setLoading(true);
    setLoadError(false);
    const query = new URLSearchParams();
    if (city !== "All cities") query.set("city", city);
    const queryString = query.size ? `?${query}` : "";
    fetch(`/api/events${queryString}`, { signal: controller.signal, headers: { accept: "application/json" } })
      .then(async (response) => {
        if (!response.ok) throw new Error("Unable to load events");
        const result = await response.json() as { events: EventItem[] };
        setEvents(result.events ?? []);
      })
      .catch((error: unknown) => {
        if (error instanceof Error && error.name === "AbortError") return;
        setLoadError(true);
      })
      .finally(() => setLoading(false));
    return () => controller.abort();
  }, [city, cityReady, reload]);

  const visibleEvents = useMemo(() => events.filter((event) => {
    const matchesSearch = `${event.title} ${event.venue_name} ${event.city} ${event.category ?? ""}`.toLowerCase().includes(search.toLowerCase());
    const matchesDate = !date || showDateKey(event.starts_at) === date;
    return matchesSearch && matchesDate;
  }), [events, search, date]);

  return (
    <main className="site-shell">
      <header className="topbar">
        <a href="/" className="wordmark" aria-label="BookMySeat home"><span className="wordmark-mark"><Ticket size={19} strokeWidth={2.1} /></span><span>bookmyseat</span></a>
        <div className="topbar-actions">
          <div className="city-picker" ref={cityPickerRef}>
            <button
              ref={cityTriggerRef}
              className="city-picker-trigger"
              type="button"
              aria-label={`Choose a city. Current city: ${city}`}
              aria-haspopup="dialog"
              aria-expanded={cityPickerOpen}
              onClick={() => cityPickerOpen ? closeCityPicker() : openCityPicker()}
              onKeyDown={(event) => {
                if (event.key === "ArrowDown" && !cityPickerOpen) {
                  event.preventDefault();
                  openCityPicker();
                }
              }}
            >
              <MapPin size={17} aria-hidden="true" />
              <span>{city === "All cities" ? "All cities" : city}</span>
              <ChevronDown className={cityPickerOpen ? "city-picker-chevron is-open" : "city-picker-chevron"} size={15} aria-hidden="true" />
            </button>
            {cityPickerOpen && <div className="city-picker-panel" role="dialog" aria-label="Choose a city">
              <div className="city-picker-panel-heading"><strong>Choose a city</strong></div>
              <label className="city-picker-search">
                <Search size={17} aria-hidden="true" />
                <input
                  ref={citySearchRef}
                  type="search"
                  role="combobox"
                  aria-label="Search cities"
                  aria-autocomplete="list"
                  aria-controls="city-picker-options"
                  aria-expanded="true"
                  aria-activedescendant={matchingCities[activeCityIndex] ? `city-option-${activeCityIndex}` : undefined}
                  placeholder="Search city"
                  value={cityQuery}
                  onChange={(event) => setCityQuery(event.target.value)}
                  onKeyDown={handleCitySearchKeyDown}
                />
              </label>
              <p className="city-picker-section-label">Popular cities</p>
              {matchingCities.length ? <div id="city-picker-options" className="city-picker-options" role="listbox" aria-label="Cities">
                {matchingCities.map((name, index) => <div
                  id={`city-option-${index}`}
                  key={name}
                  className={`city-picker-option${name === city ? " is-selected" : ""}${index === activeCityIndex ? " is-active" : ""}${name === "All cities" ? " all-cities-option" : ""}`}
                  role="option"
                  aria-selected={name === city}
                  onMouseMove={() => setActiveCityIndex(index)}
                  onClick={() => chooseCity(name)}
                >
                  <span>{name}</span>
                  {name === "All cities" && <small>Everywhere</small>}
                  {name === city && <Check size={16} aria-hidden="true" />}
                </div>)}
              </div> : <p className="city-picker-no-results" role="status">No cities found. Try another name.</p>}
            </div>}
          </div>
          <a href="/tickets" className="nav-link"><Ticket size={17} /><span>My tickets</span></a>
          <a href="/account" className="account-button" aria-label="Your account"><UserRound size={18} /></a>
        </div>
      </header>

      <section className="intro-wrap">
        <div className="intro-copy">
          <p className="eyebrow">Live near you</p>
          <h1>Find a show.</h1>
          <p className="intro-subtitle">Choose a show, then pick the seats you want.</p>
          <div className="searchbar">
            <Search size={19} aria-hidden="true" />
            <input value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Artist, event or venue" aria-label="Search events" />
          </div>
        </div>
        <div className="intro-art" aria-hidden="true">
          <img src="/artwork/live-music.jpg" alt="" />
        </div>
      </section>

      <section className="events-section" aria-labelledby="events-heading">
        <div className="section-heading">
          <div><p className="eyebrow">Handpicked for your next night out</p><h2 id="events-heading">Now booking</h2></div>
          <label className="date-filter"><CalendarDays size={17} /><span className="sr-only">Filter by date</span><input type="date" value={date} onChange={(event) => setDate(event.target.value)} aria-label="Filter by date" /></label>
        </div>

        {loading && <div className="event-grid" aria-label="Loading shows"><div className="event-skeleton" /><div className="event-skeleton" /></div>}
        {!loading && loadError && <div className="notice-card"><h3>Shows aren’t loading right now.</h3><p>Give it a moment and try again.</p><button className="text-button" onClick={() => setReload((value) => value + 1)}>Try again</button></div>}
        {!loading && !loadError && events.some((event) => event.preview_only) && <div className="preview-notice" role="status"><strong>Sample listings</strong><span>Explore the shows and seat maps. These tickets aren’t for sale.</span></div>}
        {!loading && !loadError && visibleEvents.length > 0 && <div className="event-grid">
          {visibleEvents.map((event, index) => <a href={`/shows/${encodeURIComponent(event.slug)}`} className={`event-card${index === 0 ? " featured-event" : ""}`} key={event.id}>
            <div className="event-poster">
              <img className="event-poster-image" src={event.poster_url && !failedPosters[event.id] ? event.poster_url : eventArtwork(event.category)} alt="" loading="lazy" decoding="async" referrerPolicy="no-referrer" onError={() => { if (event.poster_url && !failedPosters[event.id]) setFailedPosters((current) => ({ ...current, [event.id]: true })); }} />
              <span className="poster-category">{event.category ?? "Live"}</span>
              {event.preview_only ? <span className="preview-tag">Sample</span> : null}
            </div>
            <div className="event-card-copy">
              <div className="event-card-info"><div><h3>{event.title}</h3><p className="event-date">{formatShowDate(event.starts_at)}</p><p>{event.venue_name}{city === "All cities" ? ` · ${event.city}` : ""}</p></div><div className="event-price"><span>{event.preview_only ? "Sample price" : event.available_count > 0 ? "Tickets from" : "Availability"}</span><strong>{event.available_count > 0 && event.min_price_minor !== null ? formatPrice(event.min_price_minor, event.currency) : "Sold out"}</strong></div></div>
              <span className="event-card-cta">{event.preview_only ? "Explore seats" : event.available_count > 0 ? "Choose seats" : "View show"}</span>
            </div>
          </a>)}
        </div>}
        {!loading && !loadError && visibleEvents.length === 0 && <div className="empty-state">
          <div className="empty-icon"><Ticket size={23} /></div>
          <h3>{events.length ? "No shows match those filters." : `Nothing on sale in ${city} just yet.`}</h3>
          <p>{events.length ? "Try another date or search." : "New events will show up here as soon as tickets are released."}</p>
          {(search || date) && <button className="text-button" onClick={() => { setSearch(""); setDate(""); }}>Clear filters</button>}
        </div>}
      </section>

      <footer className="site-footer"><span>bookmyseat</span><span>Good nights, made easy.</span><a href="/for-organizers">For organizers</a></footer>
    </main>
  );
}
