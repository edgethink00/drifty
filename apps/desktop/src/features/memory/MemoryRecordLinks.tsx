import { useState } from "react";
import type { MemoryWikiLine, MemoryWikiPage } from "../screen-context/memoryWire";
import { appName } from "./memoryCopy";
import { Block, Highlight, Icon, type MemoryViewShared } from "./MemoryParts";
import type { RecordMatchGroup, RelatedRecord } from "./memoryRelatedRecords";

function EvidenceButton({ page, line, shared, grouped = false }: {
  readonly page: MemoryWikiPage; readonly line: MemoryWikiLine; readonly shared: MemoryViewShared; readonly grouped?: boolean;
}) {
  const { actions, query, time } = shared;
  return (
    <button type="button" className="work-memory-row work-memory-record-link" onClick={() => actions.onSelectPage(page.id, line.id)}>
      <span className="work-memory-row__body">
        <span className="work-memory-row__text"><Highlight text={line.text} query={query} /></span>
        <span className="work-memory-row__meta">{grouped ? page.title : `${page.title} · ${appName(line.app)} · ${time(line.observedAt)}`}</span>
      </span>
      <Icon name="chevron" size={14} />
    </button>
  );
}

const GROUPS_PER_PAGE = 8;

export function SearchRecords({ groups, shared }: { readonly groups: readonly RecordMatchGroup[]; readonly shared: MemoryViewShared }) {
  const [limit, setLimit] = useState(GROUPS_PER_PAGE);
  const { copy, time } = shared;
  if (!groups.length) return null;
  return (
    <Block title={copy.searchRecords} bare>
      <ol className="work-memory-record-groups">
        {groups.slice(0, limit).map(({ firstSeenAt, app, records }) => (
          <li key={JSON.stringify([app, firstSeenAt])}>
            <div className="work-memory-row__meta">{appName(app)} · {time(firstSeenAt)}</div>
            <ul className="work-memory-rows">{records.map(({ page, line }) => (
              <li key={page.id + ":" + line.id}><EvidenceButton page={page} line={line} shared={shared} grouped /></li>
            ))}</ul>
          </li>
        ))}
      </ol>
      {groups.length > limit ? <button type="button" className="work-memory-link" onClick={() => setLimit(limit + GROUPS_PER_PAGE)}>{copy.moreRecords}</button> : null}
    </Block>
  );
}

export function RelatedRecords({ page, records, shared }: {
  readonly page: MemoryWikiPage; readonly records: readonly RelatedRecord[]; readonly shared: MemoryViewShared;
}) {
  const { copy, actions } = shared;
  if (!records.length) return null;
  return (
    <Block title={copy.relatedRecords}>
      <ul className="work-memory-record-groups">
        {records.map((related) => (
          <li key={related.page.id}>
            <button type="button" className="work-memory-page-link" onClick={() => actions.onSelectPage(related.page.id)}>{related.page.title}</button>
            <p className="work-memory-row__meta">{copy.relationHint(related.reason.kind, related.reason.values.join(" · "))}</p>
            <ul className="work-memory-rows">
              <li><EvidenceButton page={page} line={related.here} shared={shared} /></li>
              <li><EvidenceButton page={related.page} line={related.there} shared={shared} /></li>
            </ul>
          </li>
        ))}
      </ul>
    </Block>
  );
}
