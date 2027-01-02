import { useEffect, useRef, useState } from "react";
import { Building } from "./Building.tsx";
import { alwaysShort, day, firstToShow, notUpdated, ruleText, search, serves, verdict, type Detail, type Summary } from "./text.ts";

const PAGE = "https://enugudisco.com/index.php/feeder-compliance/band-a-feeder-availability";
const ORDER = "https://nerc.gov.ng/wp-content/uploads/2025/04/EEDC-MYTO-APR-2025.pdf";
async function ask<T>(path: string): Promise<T> {
  const res = await fetch(path);
  if (!res.ok) throw new Error((await res.json().catch(() => null))?.error ?? "The figures could not be loaded");
  return res.json();
}
const inAddress = () => new URLSearchParams(location.search).get("feeder");

export function App() {
  const [list, setList] = useState<{ throughDay: string | null; checked: { on: string; updated: string | null } | null; feeders: Summary[] }>(), [name, setName] = useState(inAddress), [feeder, setFeeder] = useState<Detail>();
  const [typed, setTyped] = useState(""), [problem, setProblem] = useState(""), [attempt, setAttempt] = useState(0);
  /** True once the visitor has picked a feeder, so the answer is brought into view. */
  const picked = useRef(false);

  useEffect(() => { ask<typeof list>("/api/feeders").then((l) => { setList(l); setName((n) => n ?? firstToShow(l!.feeders)); }, (e) => setProblem(e.message)); }, [attempt]);
  useEffect(() => {
    if (!name) return;
    let current = true;
    ask<Detail>(`/api/feeders/${encodeURIComponent(name)}`).then((f) => { if (current) { setFeeder(f); setProblem(""); } }, (e) => { if (current) { setFeeder(undefined); setProblem(e.message); } });
    return () => { current = false; };
  }, [name, attempt]);
  useEffect(() => { const back = () => setName(inAddress() ?? (list ? firstToShow(list.feeders) : null)); addEventListener("popstate", back); return () => removeEventListener("popstate", back); }, [list]);

  const choose = (n: string) => { history.pushState(null, "", `?feeder=${encodeURIComponent(n)}`); setName(n); setTyped(""); picked.current = true; if (n === feeder?.name) showAnswer(); };
  const found = search(list?.feeders ?? [], typed), always = alwaysShort(list?.feeders ?? []);

  return (
    <>
      <header>
        <p className="brand">Feederproof</p>
        <h1>Did your area get its 20 hours?</h1>
        <p className="intro">EEDC is the electricity company for Nigeria's South-East. Its Band A customers pay a higher price for at least 20 hours of power a day, but EEDC publishes the real hours only as a picture. We read that picture for you.</p>
        {list && !list.feeders.length && <p className="latest">No figures are saved yet. Come back after EEDC's next picture is read.</p>}
        {list?.throughDay && <p className="latest">Latest figures from EEDC: {day(list.throughDay, { day: "numeric", month: "long", year: "numeric" })}</p>}
        {notUpdated(list?.checked) && <p className="late">{notUpdated(list?.checked)} NERC's order says these hours must be published every day.</p>}
        <Words />
        <form role="search" onSubmit={(e) => { e.preventDefault(); if (found[0]) choose(found[0].name); }}>
          <label htmlFor="find">Find your area or feeder</label>
          <input id="find" type="search" autoComplete="off" aria-describedby="hint" placeholder="Type your area, such as Nkwelle" value={typed} onChange={(e) => setTyped(e.target.value)} />
          <p id="hint" className="hint">An area can have more than one feeder. If you're not sure which is yours, ask EEDC.</p>
          {typed.trim() && <Results feeders={found.slice(0, 8)} more={found.length - 8} choose={choose} />}
        </form>
      </header>
      <main>
        {problem && <div className="problem" role="alert"><p>{problem}. {problem.startsWith("No feeder") ? "Search for it above." : "Check your connection."}</p><button onClick={() => { setProblem(""); setAttempt((n) => n + 1); }}>Try again</button></div>}
        {feeder && <Feeder key={feeder.name} f={feeder} show={picked.current} />}
        {always.feeders.length > 0 && (
          <details className="always">
            <summary>{always.text}</summary>
            <Results feeders={always.feeders} more={0} choose={choose} />
          </details>
        )}
      </main>
      <footer><p>Figures come from <a href={PAGE}>EEDC's Band A table</a>. Feederproof is independent and is not part of EEDC.</p></footer>
    </>
  );
}

/** For readers who don't know Nigeria's electricity system. */
function Words() {
  return (
    <details className="words">
      <summary>Not from Nigeria? What these words mean</summary>
      <dl>
        <dt>EEDC</dt>
        <dd>Enugu Electricity Distribution Company. It delivers electricity to homes and businesses in five states: Abia, Anambra, Ebonyi, Enugu and Imo. Other companies serve the rest of the country, such as Ikeja Electric (IKEDC) in Lagos. Feederproof covers EEDC first.</dd>
        <dt>Feeder</dt>
        <dd>The power line that supplies an area. People on the same feeder usually have power, or lose it, together. The 11KV or 33KV in its name is the line's voltage.</dd>
        <dt>Band A</dt>
        <dd>Feeders are sorted into bands by the least power they should get each day: A is 20 hours, B is 16, C is 12, D is 8 and E is 4. Band A customers pay the highest price.</dd>
        <dt>NERC</dt>
        <dd>The Nigerian Electricity Regulatory Commission, the national regulator. <a href={ORDER}>Its order</a> tells EEDC to publish Band A supply hours on its website every day, and says what must happen after short days.</dd>
      </dl>
    </details>
  );
}

function Results({ feeders, more, choose }: { feeders: Summary[]; more: number; choose: (name: string) => void }) {
  if (!feeders.length) return <p className="none" role="status">No area or feeder matches that. Try one word, such as the town.</p>;
  return (
    <ul className="results">
      {feeders.map((f) => <li key={f.name}><button type="button" onClick={() => choose(f.name)}><span>{f.name}{f.place && <small>{serves(f.place)}</small>}</span><span className="hours">{f.hours.map((h) => h ?? "?").join(", ")}</span></button></li>)}
      {more > 0 && <li className="none">{more} more. Keep typing to narrow it down.</li>}
    </ul>
  );
}

/** Moves to the chosen feeder, for the eye and for a screen reader. */
function showAnswer() {
  const heading = document.getElementById("answer");
  heading?.focus({ preventScroll: true });
  heading?.closest("section")?.scrollIntoView({ block: "start", behavior: matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth" });
}

function Feeder({ f, show }: { f: Detail; show: boolean }) {
  const street = useRef<HTMLOListElement>(null), held = f.days.filter((d) => d.value === null), last = f.days[f.days.length - 1], proof = [...last.seen].pop();
  useEffect(() => { street.current?.scrollTo({ left: street.current.scrollWidth }); if (show) showAnswer(); }, []);
  return (
    <article>
      <section className="night">
        <h2 id="answer" tabIndex={-1}>{f.name}</h2>
        {f.place && <p className="serves">Serves {serves(f.place)}</p>}
        <p className="verdict">{f.bandA ? verdict(f) : "EEDC does not mark this feeder as Band A, so the 20-hour rule is not applied"}</p>
        <ol className="street" ref={street}>{f.days.map((d) => <Building key={d.date} d={d} />)}</ol>
        <p className="key">Each lit window is one hour of electricity that day. EEDC publishes the total, not which hours. The line marks 20 hours.</p>
      </section>

      {held.length > 0 && <section><h3>Unknown days</h3><ul className="held">{held.map((d) => <li key={d.date}>{day(d.date)}: {d.why}.</li>)}</ul><p>An unknown day is never counted as short.</p></section>}

      {f.bandA && (
        <section>
          <h3>What the rule says</h3>
          <p>{ruleText(f)} <a href={ORDER}>Read the order</a></p>
          {f.average && <p>The average for 1 to {day(f.average.throughDay)} is {f.average.value.toFixed(2)} hours. {f.average.value < 20 ? `${f.averageRule}.` : f.run.shortDays > 0 && "It hides the short days."}</p>}
          {f.ownRegulator && <p>MainPower supplies Enugu State, which has its own regulator, so these national rules may not apply.</p>}
        </section>
      )}

      {f.forecast && <section><h3>Forecast for {day(f.forecast.target)}</h3><p><b>{Math.round(f.forecast.chance * 100)}% chance</b> of fewer than 20 hours. Made on {day(f.forecast.askedAt)} by Numinous-1, a forecasting model from Bittensor's subnet 6.</p></section>}

      {proof && <Proof sha256={proof.sha256} />}
      {f.complaint && <Letter text={f.complaint} />}
    </article>
  );
}

function Proof({ sha256 }: { sha256: string }) {
  const [state, setState] = useState<"" | "checking" | "same" | "different" | "failed">(""), [from, setFrom] = useState(""), src = `/api/pictures/${sha256}`;
  const check = async () => {
    setState("checking");
    try {
      const res = await fetch(src, { cache: "reload" });
      if (!res.ok) throw new Error();
      const hash = [...new Uint8Array(await crypto.subtle.digest("SHA-256", await res.arrayBuffer()))].map((b) => b.toString(16).padStart(2, "0")).join("");
      setFrom(res.headers.get("X-Picture-From") ?? "");
      setState(hash === sha256 ? "same" : "different");
    } catch { setState("failed"); }
  };
  return (
    <section>
      <h3>See the proof</h3>
      <p>These figures come from EEDC's own picture. We keep the original, because EEDC replaces it with each update.</p>
      <p className="actions"><a className="button" href={src} target="_blank" rel="noreferrer">Open EEDC's picture</a><button onClick={check} disabled={state === "checking"}>Check that it is unchanged</button></p>
      <p role="status">{{ "": "", checking: "Checking the picture on your device", same: `Unchanged. The picture matches the fingerprint taken when it was saved.${from === "Hippius" ? " This copy came from Hippius, a storage network on Bittensor that Feederproof does not run." : ""}`, different: "The picture does not match its fingerprint. Do not rely on it.", failed: "The picture could not be checked. Try again." }[state]}</p>
      <p className="print">Fingerprint (SHA-256): <span>{sha256}</span></p>
    </section>
  );
}

function Letter({ text }: { text: string }) {
  const [letter, setLetter] = useState(text), [said, setSaid] = useState("");
  const copy = () => navigator.clipboard.writeText(letter).then(() => setSaid("Letter copied"), () => setSaid("Your browser blocked copying. Select the text and copy it."));
  return (
    <section>
      <h3>Write to EEDC</h3>
      <p>Change anything you like, add your details, then send it yourself. Feederproof never sends it or sees what you type.</p>
      <label htmlFor="letter" className="hidden">Your letter</label>
      <textarea id="letter" value={letter} rows={16} onChange={(e) => { setLetter(e.target.value); setSaid(""); }} />
      <p className="actions"><button className="main" onClick={copy}>Copy the letter</button><span role="status">{said}</span></p>
    </section>
  );
}
