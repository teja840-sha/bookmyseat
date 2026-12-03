import Link from "next/link";
import { Check, MapPinned, ScanLine, TicketCheck } from "lucide-react";

const details = [
  {
    icon: MapPinned,
    title: "One map for every seat",
    copy: "Publish your venue layout, sections, rows and prices. Availability comes from the same inventory ledger every time a customer checks.",
  },
  {
    icon: TicketCheck,
    title: "A booking that holds together",
    copy: "A group selection is reserved as one operation. If any seat is taken, the whole selection stays available for another choice.",
  },
  {
    icon: ScanLine,
    title: "A clear handoff at the door",
    copy: "Every confirmed seat gets its own scannable ticket. Venue devices can validate entry once, against the show they are assigned to.",
  },
];

export const metadata = {
  title: "For venues and promoters · BookMySeat",
  description: "Sell reserved seats from one live venue map, with clear holds and ticket check-in.",
};

export default function ForOrganizersPage() {
  return (
    <main className="site-shell organizer-page">
      <header className="topbar">
        <Link href="/" className="wordmark"><span className="wordmark-mark"><TicketCheck size={19} /></span><span>bookmyseat</span></Link>
        <div className="topbar-actions"><Link href="/" className="nav-link">Find a show</Link><Link href="/tickets" className="nav-link">My tickets</Link></div>
      </header>

      <section className="organizer-hero">
        <p className="eyebrow">For venues and promoters</p>
        <h1>Sell from one<br /><em>live seat map.</em></h1>
        <p>Give people a clear view of the room, a fair chance at the seats they choose, and a ticket that is ready at the door.</p>
        <Link className="primary-button" href="/openapi.yaml">Explore the integration</Link>
      </section>

      <section className="organizer-grid" aria-label="How ticket sales work">
        {details.map(({ icon: Icon, title, copy }) => <article className="organizer-feature" key={title}>
          <span className="organizer-feature-icon"><Icon size={21} /></span>
          <h2>{title}</h2>
          <p>{copy}</p>
        </article>)}
      </section>

      <section className="organizer-note">
        <span><Check size={18} /></span>
        <div><strong>One physical seat, one owner.</strong><p>If you sell through multiple channels, each channel must reserve against the same venue inventory or a block the venue has allocated. A listing on its own never copies or protects seats.</p></div>
      </section>

      <footer className="site-footer"><span>bookmyseat</span><span>Good nights, made easy.</span><Link href="/">Browse shows</Link></footer>
    </main>
  );
}
