import { useId, useState } from "react";
import type { MemoryIdentityEvidence, MemoryIdentityReview, MemoryMe, MemoryWikiPage } from "../screen-context/memoryWire";
import { Icon, type MemoryViewShared } from "./MemoryParts";

function nameKey(value: string) {
  return value.normalize("NFKC").toLowerCase().replace(/[^\p{L}\p{N}]/gu, "");
}

function Evidence({ evidence, pages, shared, label }: {
  readonly evidence: MemoryIdentityEvidence; readonly pages: readonly MemoryWikiPage[];
  readonly shared: MemoryViewShared; readonly label?: string;
}) {
  const page = pages.find((item) => item.id === evidence.pageId);
  const line = page?.lines.find((item) => item.id === evidence.lineId && item.status === "current");
  if (!page || !line) return null;
  return <button type="button" className="work-memory-row work-memory-record-link work-memory-review__evidence"
    onClick={() => shared.actions.onSelectPage(page.id, line.id)}>
    <span className="work-memory-row__body">
      <span className="work-memory-row__meta">{label ? label + " · " : ""}{page.title}</span>
      <span className="work-memory-row__text">{line.text}</span>
    </span>
    <Icon name="chevron" size={14} />
  </button>;
}

export function MemoryIdentityReviewPanel({ review, pages, me, shared, headingId }: {
  readonly review: MemoryIdentityReview; readonly pages: readonly MemoryWikiPage[]; readonly me: MemoryMe | null;
  readonly shared: MemoryViewShared; readonly headingId: string;
}) {
  const copy = shared.copy.identityReview;
  const inputId = useId();
  const [name, setName] = useState("");
  const key = nameKey(name);
  const ownerMatches = key ? review.aboutMe.filter(({ person }) => {
    const page = pages.find((item) => item.id === person.pageId);
    return page && nameKey(page.title) === key;
  }) : [];

  return <div className="work-memory-doc work-memory-review">
    <header>
      <h2 id={headingId} className="work-memory-title">{copy.title}</h2>
      <p className="work-memory-quiet">{copy.scanned(review.scannedPages)}</p>
    </header>
    <section className="work-memory-review__section">
      <h3>{copy.owner}</h3>
      <label htmlFor={inputId}>{copy.name}</label>
      <input id={inputId} type="search" maxLength={80} value={name} onChange={(event) => setName(event.target.value)} />
      <div aria-live="polite" className="work-memory-review__results">
        {!key ? null : ownerMatches.length === 0 ? <p className="work-memory-quiet">{copy.ownerEmpty}</p> :
          ownerMatches.map(({ point, person, cited }) => (
            <article className="work-memory-review__item" key={person.pageId + ":" + point}>
              <h4>{pages.find((item) => item.id === person.pageId)?.title}</h4>
              <p className="work-memory-review__statement">{copy.peopleEntry} · {me?.people[point]?.text.replace(/\[\[([^\]]+)\]\]/g, "$1")}</p>
              <p className="work-memory-quiet">{copy.ownerReason}</p>
              <div className="work-memory-review__pair">
                <Evidence evidence={cited} pages={pages} shared={shared} label={copy.citedLine} />
                <Evidence evidence={person} pages={pages} shared={shared} label={copy.personLine} />
              </div>
              {cited.lineId === person.lineId ? <p className="work-memory-quiet">{copy.sharedLine}</p> : null}
            </article>
          ))}
      </div>
    </section>
    <section className="work-memory-review__section">
      <h3>{copy.duplicates}</h3>
      {review.duplicates.length === 0 ? <p className="work-memory-quiet">{copy.duplicatesEmpty}</p> :
        <ul className="work-memory-review__list">{review.duplicates.map(({ left, right, reason }) => (
          <li className="work-memory-review__item" key={left.pageId + ":" + right.pageId}>
            <p className="work-memory-quiet">{reason === "same_name" ? copy.sameName : copy.similarName}</p>
            <div className="work-memory-review__pair">
              <Evidence evidence={left} pages={pages} shared={shared} />
              <Evidence evidence={right} pages={pages} shared={shared} />
            </div>
          </li>
        ))}</ul>}
    </section>
  </div>;
}
