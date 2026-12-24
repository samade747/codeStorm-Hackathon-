import { getSay } from "@/lib/i18n/server";
import Link from "next/link";
import { GroupMark, RequestLabel } from "@/components/Label";
import { currentUser } from "@/lib/auth";
import { GROUPS, isGroup, RULES } from "@/lib/blood";
import { plural } from "@/lib/format";
import { isBloodKind, isKind, KIND, PUBLIC_KINDS } from "@/lib/kinds";
import { countryName, isCountry } from "@/lib/places";
import { openCountries, openRequests, suits } from "@/lib/queries";

export default async function Home({ searchParams }: { searchParams: Promise<{ group?: string; kind?: string; country?: string }> }) {
  const tr = await getSay();
  const query = await searchParams;
  const kind = isKind(query.kind) && query.kind !== "organ" ? query.kind : undefined;
  const showGroups = !kind || isBloodKind(kind);
  const group = showGroups && isGroup(query.group) ? query.group : undefined;
  const country = isCountry(query.country) ? query.country : undefined;
  const link = (next: { kind?: string; group?: string }) => {
    const q = new URLSearchParams(Object.entries({ country, ...next }).filter((e): e is [string, string] => !!e[1])).toString();
    return `/${q && `?${q}`}#needs`;
  };

  const [all, countries, user] = await Promise.all([openRequests(country), openCountries(), currentUser()]);
  const options = [...new Set([...countries, ...(country ? [country] : [])])].map((c): [string, string] => [c, countryName(c)]).sort((a, b) => a[1].localeCompare(b[1], "en"));
  const shown = all.filter((r) => (!kind || r.kind === kind) && (!group || (isBloodKind(r.kind) && suits(r, group))));
  const top = all[0];

  return tr(
    <>
      <section className="hero">
        <div>
          <h1>A hospital checked it. Now it needs a donor.</h1>
          <p className="lead">Blood, money, medicine, a wheelchair or an hour of your time: families ask, the hospital confirms the need, and Qatra calls the people nearby who can give it.</p>
          <div className="row">
            {user ? <Link href="/dashboard" className="btn">Open your dashboard</Link> : (
              <>
                <Link href="/register?role=donor" className="btn">Become a donor</Link>
                <Link href="/register?role=requester" className="btn btn-ghost">Ask for help</Link>
              </>
            )}
          </div>
        </div>
        {top && <RequestLabel r={top} size="lg" />}
      </section>

      <section id="needs">
        <div className="between"><h2>Who can you help today?</h2><Link href="/available">See what donors have available</Link></div>
        {options.length > 0 && <form method="get" action="/#needs" className="country">
          {kind && <input type="hidden" name="kind" value={kind} />}
          {group && <input type="hidden" name="group" value={group} />}
          <label className="field">
            <span>Country</span>
            <select key={country} name="country" defaultValue={country ?? ""}>
              <option value="">Everywhere</option>
              {options.map(([c, name]) => <option key={c} value={c}>{name}</option>)}
            </select>
          </label>
          <button className="btn btn-ghost">Show</button>
        </form>}
        <nav className="tabs" aria-label="Kind of help">
          <Link href={link({ group })} scroll={false} aria-current={kind ? undefined : "true"}>All</Link>
          {PUBLIC_KINDS.map((k) => (
            <Link key={k} href={link({ kind: k, group: isBloodKind(k) ? group : undefined })} scroll={false} aria-current={kind === k ? "true" : undefined}>{KIND[k].title}</Link>
          ))}
        </nav>
        {showGroups && (
          <div className="picker" role="group" aria-label="Your blood group">
            {GROUPS.map((g) => (
              <Link key={g} href={link({ kind, group: group === g ? undefined : g })} scroll={false} aria-current={group === g ? "true" : undefined}>
                <GroupMark group={g} size="sm" />
              </Link>
            ))}
          </div>
        )}
        <p className="count" role="status">{plural(shown.length, "open request")}{group && ` for ${group} donors`}</p>
        {shown.length ? (
          <div className="board">{shown.map((r) => <RequestLabel key={r.id} r={r} exact={!!group && group === r.blood_group} />)}</div>
        ) : (
          <p className="empty">Nothing is needed here right now. <Link href="/register?role=donor">Join as a donor</Link> and we will alert you when something is.</p>
        )}
      </section>

      <section className="between">
        <div><h2>Need to see a doctor?</h2><p className="muted">Book a time with a doctor at a verified hospital or clinic, or get a token for its OPD.</p></div>
        <div className="row"><Link href="/doctors" className="btn">Find a doctor</Link><Link href="/hospitals" className="btn btn-ghost">Find a hospital or clinic</Link></div>
      </section>

      <section className="split">
        <div>
          <h2>How a request becomes a donation</h2>
          <ol className="steps">
            <li><strong>The family asks.</strong> They name the patient, the hospital and what is needed.</li>
            <li><strong>The hospital confirms.</strong> Nothing is public until staff have checked the case.</li>
            <li><strong>Donors are called.</strong> Blood goes to exact matches first, and O negative is saved for those who can take nothing else.</li>
            <li><strong>The donor shows a code.</strong> The hospital receives the blood, money or goods itself, and the family sees it at once.</li>
          </ol>
        </div>
        <div>
          <h2>Can you give blood?</h2>
          <ul className="rules">
            <li>You are {RULES.minAge} to {RULES.maxAge} years old and weigh at least {RULES.minWeightKg} kg.</li>
            <li>You last gave blood {RULES.restDays.male / 7} weeks ago or more for men, {RULES.restDays.female / 7} for women.</li>
            <li>You feel well, with no cold, fever or infection, and have had no tattoo in the past 6 months.</li>
          </ul>
          <p className="muted">Based on World Health Organization donor guidance. The hospital makes the final check.</p>
          <h2>Organs are different</h2>
          <p>You can carry a donor card that records your wish to give after death. We never advertise a patient who needs an organ or look for a living donor, because the law leaves that to hospitals and transplant authorities.</p>
        </div>
      </section>
    </>
  );
}
