import {
  txt,
  btn,
  badge,
  link,
  date,
  empty,
  isOpen,
  refName,
  prRefs,
  where,
  lanes,
  results,
  releases,
} from "./shared.jsx";
function ItemCard({ release: r, item, preview, activeItem, onOpen, onEdit }) {
  const ref = refName(item);
  const deps = prRefs(r, item.depends_on || []),
    fixes = prRefs(r, item.resolved_by || []);
  return (
    <article
      className="queue-row"
      data-selected={!preview && item.id === activeItem ? "true" : null}
    >
      <div className="row-ref">{link(ref, item.url, "ref")}</div>
      <div className="row-story">
        <h3>
          {preview ? (
            <a href={where("/queue", r, item.id)}>{item.title}</a>
          ) : (
            <button
              type="button"
              className="row-open"
              aria-pressed={String(item.id === activeItem)}
              onClick={() => onOpen(item.id)}
            >
              {item.title}
            </button>
          )}
        </h3>
        {(preview || item.id !== activeItem) &&
          item.summary &&
          txt(item.summary, "row-note")}
        {deps.length > 0 && <p className="row-links">前置{deps}</p>}
        {fixes.length > 0 && <p className="row-links">修复{fixes}</p>}
        {item.head && (
          <details className="row-commits">
            <summary>提交</summary>
            <code title={item.head}>{item.head.slice(0, 9)}</code>
            {item.base && (
              <code title={item.base}>{item.base.slice(0, 9)}</code>
            )}
            {item.base_ref}
          </details>
        )}
      </div>
      {preview
        ? null
        : btn("编辑", () => onEdit(item), "mini", {
            "aria-label": "编辑 " + ref,
          })}
    </article>
  );
}
function Queue({
  release: r,
  preview = false,
  activeLane,
  activeItem,
  queueFilter,
  searchTerm,
  onOpen,
  onEdit,
  onLane,
  onFilter,
  onSearch,
}) {
  const rows = (r.items || []).filter(isOpen);
  const visibleLane = preview ? "pending" : activeLane;
  const visibleRows = rows.filter((x) => x.lane === visibleLane);
  const tabs = (
    <nav className="queue-tabs" aria-label="归属筛选">
      {Object.entries(lanes).map(([k, v]) => (
        <button
          key={k}
          type="button"
          aria-pressed={String(activeLane === k)}
          data-lane={k}
          onClick={() => onLane(k)}
        >
          {v}
          <span>{rows.filter((x) => x.lane === k).length}</span>
        </button>
      ))}
    </nav>
  );
  const field = (
    <input
      name="query"
      aria-label="查找 PR 或 Issue"
      placeholder="编号、标题或评审意见"
      type="search"
      defaultValue={searchTerm}
    />
  );
  const filter = (
    <select
      value={queueFilter}
      aria-label="筛选仓库"
      onChange={(e) => onFilter(e.target.value)}
    >
      {[
        ["all", "全部仓库"],
        ["engine", "后端 dev"],
        ["chat", "前端 main"],
      ].map(([k, v]) => (
        <option key={k} value={k}>
          {v}
        </option>
      ))}
    </select>
  );
  const search = (
    <form
      className="queue-search"
      onSubmit={(e) => {
        e.preventDefault();
        onSearch(String(new FormData(e.currentTarget).get("query")).trim());
      }}
    >
      {field}
      <button className="btn" type="submit">
        查找
      </button>
      {filter}
    </form>
  );
  const out = visibleRows.filter(
    (x) =>
      preview ||
      ((queueFilter === "all" || queueFilter === x.repo) &&
        (!searchTerm ||
          [x.title, x.summary, x.number, refName(x)]
            .join(" ")
            .toLowerCase()
            .includes(searchTerm.toLowerCase().replace(/^#(?=\d)/, "")))),
  );
  const first = preview ? out.slice(0, 6) : out;
  return (
    <section className="queue surface" aria-labelledby="queue-heading">
      <div className="section-head">
        <div>
          <h2 id="queue-heading">{preview ? "待处理变更" : "变更清单"}</h2>
          {preview && out.length > 6 && txt("显示前 6 项", "meta")}
        </div>
        {preview ? (
          <a className="btn" href={where("/queue", r)}>
            进入评审
          </a>
        ) : (
          btn("添加 PR 或 Issue", () => onEdit(), "primary")
        )}
      </div>
      {preview ? null : tabs}
      {preview ? null : search}
      {first.length
        ? [
            ["engine", "后端", "dev"],
            ["chat", "前端", "main"],
          ]
            .filter(([k]) => first.some((x) => x.repo === k))
            .map(([repo, label, branch]) => (
              <section key={repo} className="repo-group">
                <header className="repo-head">
                  <h3>{label}</h3>
                  <code>{branch}</code>
                </header>
                {first
                  .filter((x) => x.repo === repo)
                  .map((x) => (
                    <ItemCard
                      key={x.id}
                      release={r}
                      item={x}
                      preview={preview}
                      activeItem={activeItem}
                      onOpen={onOpen}
                      onEdit={onEdit}
                    />
                  ))}
              </section>
            ))
        : empty(
            searchTerm && !preview
              ? "没有符合条件的条目"
              : visibleLane === "pending"
                ? "没有待处理项"
                : "此分组没有条目",
          )}
      {preview && out.length > 6 ? (
        <a className="list-more" href={where("/queue", r)}>
          {"查看全部 " + out.length + " 项"}
        </a>
      ) : null}
    </section>
  );
}
function Readiness({ release: r, onVerify, onApprove }) {
  const items = (r.items || []).filter(isOpen);
  const picked = items.filter((x) => x.lane === "included");
  const pending = items.filter((x) => x.lane === "pending").length;
  const missing = picked.filter(
    (x) =>
      x.kind === "issue" &&
      (!(x.resolved_by || []).length ||
        !x.resolved_by.every((id) =>
          picked.some((p) => p.id === id && p.kind === "pr"),
        )),
  ).length;
  const batch = [...(r.records || [])]
    .reverse()
    .find((t) => t.scope === "batch" && t.revision === r.revision);
  const approved = r.status === "approved";
  const havePr = picked.some((x) => x.kind === "pr");
  const includedIssues = picked.filter((x) => x.kind === "issue").length;
  const missingDeps = picked.filter((x) =>
    (x.depends_on || []).some(
      (id) => !picked.some((p) => p.id === id && p.kind === "pr"),
    ),
  ).length;
  const missingSha = picked.filter(
    (x) => x.kind === "pr" && (!x.head || !x.base),
  ).length;
  const stateLines = [
    [
      pending
        ? "待处理项 " + pending + " 条"
        : havePr
          ? "变更范围已列齐"
          : "尚未纳入 PR",
      pending > 0 || !havePr,
    ],
    [
      missing
        ? missing + " 个 Issue 缺修复 PR"
        : includedIssues
          ? "Issue 已关联修复 PR"
          : "本批无纳入的 Issue",
      missing > 0,
    ],
    [
      batch?.status === "pass"
        ? "整批记录已提交"
        : batch
          ? "整批测试" + (results[batch.status] || "未测")
          : "缺当前整批通过记录",
      batch?.status !== "pass",
    ],
  ];
  if (missingDeps) stateLines.push([missingDeps + " 项缺前置 PR", true]);
  if (missingSha) stateLines.push([missingSha + " 条 PR 缺提交记录", true]);
  const blocked = stateLines.some(([, wait]) => wait);
  return (
    <section className="readiness surface" aria-label="发版检查">
      <div className="section-head">
        <h2>发版检查</h2>
        {badge(
          approved ? "已批准" : blocked ? "未就绪" : "待核对",
          approved ? "pass" : blocked ? "partial" : "",
        )}
      </div>
      <ul className="checks">
        {stateLines.map(([label, wait]) => (
          <li key={label}>
            <span
              className="check-dot"
              data-wait={String(wait)}
              aria-hidden="true"
            />
            {label}
          </li>
        ))}
      </ul>
      {approved
        ? btn("核对批准状态", onVerify)
        : btn("批准当前批次", onApprove, blocked ? "" : "primary", {
            disabled: blocked,
          })}
    </section>
  );
}
function attachment(a) {
  const url = "/api/evidence/" + encodeURIComponent(a.id);
  if (a.mime === "image/png" || a.mime === "image/jpeg")
    return (
      <a
        key={a.id}
        className="attachment"
        href={url}
        target="_blank"
        rel="noopener"
      >
        <img src={url} alt={a.name} loading="lazy" />
        {a.name}
      </a>
    );
  return (
    <a key={a.id} className="attachment" href={url} download={a.name}>
      {a.name}
    </a>
  );
}
function recordHeadline(r, t) {
  return [
    t.scope === "batch" ? "整批" : "单项",
    r.items.find((x) => x.id === t.item_id)?.title,
    date(t.created_at),
  ]
    .filter(Boolean)
    .join(" / ");
}
function markEvidence(t, r) {
  return (
    <>
      {badge(results[t.status] || "未测", t.status)}
      {t.revision !== r.revision && badge("已过期", "partial")}
    </>
  );
}
function Evidence({
  release: r,
  preview = false,
  activeEvidence,
  onSelect,
  headingRef,
}) {
  const records = [...(r.records || [])].reverse();
  if (preview) {
    const t = records[0];
    return (
      <section className="evidence-pane surface">
        <div className="section-head">
          <h2>最近的测试证据</h2>
          <a href={where("/evidence", r)} className="minor-link">
            查看全部
          </a>
        </div>
        {t ? (
          <details className="evidence" open={true}>
            <summary>
              {t.label} {markEvidence(t, r)}
            </summary>
            <div className="evidence-body">
              {txt(recordHeadline(r, t), "meta")}
              {txt(t.summary, "report-excerpt")}
              {t.attachments?.length > 0 &&
                txt(t.attachments.length + " 个附件", "meta")}
            </div>
          </details>
        ) : (
          empty("还没有测试记录")
        )}
      </section>
    );
  }
  const t = records.find((x) => x.id === activeEvidence) || records[0];
  return (
    <div className="evidence-layout">
      <section className="surface evidence-list">
        <div className="section-head">
          <h2>测试记录</h2>
          <span className="meta">{records.length + " 条"}</span>
        </div>
        {records.length
          ? records.map((x) => (
              <button
                key={x.id}
                className="evidence-choice"
                type="button"
                aria-pressed={String(t?.id === x.id)}
                onClick={() => onSelect(x.id)}
              >
                <span className="label-line">
                  <strong>{x.label}</strong>
                  {markEvidence(x, r)}
                </span>
                <small className="meta">{recordHeadline(r, x)}</small>
              </button>
            ))
          : empty("上传测试记录后，可以在此核对原图和报告。")}
      </section>
      <section className="surface report-detail">
        {t ? (
          <>
            <div className="section-head">
              <h2 tabIndex={-1} ref={headingRef}>
                {t.label}
              </h2>
              <div className="label-line">{markEvidence(t, r)}</div>
            </div>
            {txt(recordHeadline(r, t) + " / 修订 " + t.revision, "meta")}
            {txt(t.summary, "report-body")}
            {renderAttachments(t.attachments || [])}
          </>
        ) : (
          <div className="blank-report">
            <h2>没有可查看的测试记录</h2>
          </div>
        )}
      </section>
    </div>
  );
}
function renderAttachments(files) {
  const isImage = (a) => a.mime === "image/png" || a.mime === "image/jpeg";
  const mark = {
    before: /(?:before|修复前|改前)/i,
    after: /(?:after|修复后|改后)/i,
  };
  const groups = new Map();
  for (const f of files.filter(isImage)) {
    const name = f.name.replace(/\.[^.]+$/, "");
    const before = mark.before.test(name),
      after = mark.after.test(name);
    if (before === after) continue;
    const side = before ? "before" : "after";
    const stem = name
      .replace(mark[side], "")
      .replace(/[-_\s]+/g, "")
      .toLowerCase();
    if (!groups.has(stem))
      groups.set(stem, {
        before: [],
        after: [],
      });
    groups.get(stem)[side].push(f);
  }
  const pairs = [...groups.values()].filter(
    (g) => g.before.length === 1 && g.after.length === 1,
  );
  const paired = new Set(pairs.flatMap((g) => [g.before[0], g.after[0]]));
  const other = files.filter((x) => !paired.has(x));
  return (
    <>
      {pairs.map((g) => (
        <div
          key={g.before[0].id}
          className="comparison"
          aria-label="改前改后对比"
        >
          {[
            [g.before[0], "改前"],
            [g.after[0], "改后"],
          ].map(([x, title]) => (
            <figure key={title}>
              <figcaption>{title}</figcaption>
              {attachment(x)}
            </figure>
          ))}
        </div>
      ))}
      {other.length > 0 && (
        <div className="attachment-grid">{other.map(attachment)}</div>
      )}
    </>
  );
}
function ReleaseHeader({ release: r, kind, onUpload, onCreate }) {
  const label =
    kind === "queue"
      ? "变更评审"
      : kind === "evidence"
        ? "测试证据"
        : r.version;
  const extra =
    kind === "evidence" ? (
      btn("上传测试记录", onUpload, "primary")
    ) : kind === "queue" ? (
      <a className="btn" href={where("/", r)}>
        返回版本总览
      </a>
    ) : (
      btn("新建版本", onCreate, "primary")
    );
  return (
    <section className="release-heading">
      <div>
        <div className="version-title">
          <h1>{label}</h1>
          {badge(
            releases[r.status] || "待发版",
            r.status === "approved" ? "pass" : "",
          )}
        </div>
        {kind === "overview" && r.summary && txt(r.summary, "version-summary")}
        <p className="version-meta">
          {kind !== "overview" && <span>{r.version}</span>}
          <span>{"修订 " + r.revision}</span>
          {r.approved_at && <span>{"批准于 " + date(r.approved_at)}</span>}
        </p>
      </div>
      {extra}
    </section>
  );
}
function Workflow({ release: r }) {
  const picked = (r.items || []).filter(
    (x) => x.lane === "included" && isOpen(x),
  ).length;
  const pending = (r.items || []).filter(
    (x) => x.lane === "pending" && isOpen(x),
  ).length;
  const batch = [...(r.records || [])]
    .reverse()
    .find((t) => t.scope === "batch" && t.revision === r.revision);
  const steps = [
    [
      "候选范围",
      pending
        ? pending + " 项待处理"
        : picked
          ? picked + " 项已纳入"
          : "尚未纳入条目",
      pending ? "wait" : picked ? "done" : "idle",
      where("/queue", r),
    ],
    [
      "批次验收",
      batch ? results[batch.status] : "缺整批记录",
      batch?.status === "pass" ? "done" : "wait",
      where("/evidence", r),
    ],
    [
      "管理员审批",
      r.status === "approved"
        ? "已批准"
        : r.status === "paused"
          ? "已暂停"
          : "未批准",
      r.status === "approved" ? "done" : "idle",
      "#release-gate",
    ],
  ];
  return (
    <nav className="workflow" aria-label="发版流程">
      {steps.map(([title, status, tone, href], i) => (
        <a key={title} href={href} className="workflow-step" data-state={tone}>
          <span className="step-number">{String(i + 1)}</span>
          <span>
            <strong>{title}</strong>
            <small>{status}</small>
          </span>
        </a>
      ))}
    </nav>
  );
}
function ItemInspector({ release: r, activeItem, headingRef, onEdit }) {
  const x = (r.items || []).find((p) => isOpen(p) && p.id === activeItem);
  return (
    <aside className="item-inspector surface" aria-label="条目详情">
      {x ? (
        <>
          <div className="section-head">
            {link(refName(x), x.url, "ref")}
            {badge(
              lanes[x.lane] || "待处理",
              x.lane === "pending" ? "partial" : "",
            )}
          </div>
          <h2 tabIndex={-1} ref={headingRef}>
            {x.title}
          </h2>
          {txt(
            x.repo === "engine"
              ? "后端 / " + (x.base_ref || "dev")
              : "前端 / " + (x.base_ref || "main"),
            "meta",
          )}
          <section>
            <h3>评审意见</h3>
            {x.summary ? txt(x.summary, "report-body") : empty("未写评审意见")}
          </section>
          {x.depends_on?.length > 0 && (
            <section>
              <h3>前置 PR</h3>
              <p className="row-links">{prRefs(r, x.depends_on)}</p>
            </section>
          )}
          {x.resolved_by?.length > 0 && (
            <section>
              <h3>处理 PR</h3>
              <p className="row-links">{prRefs(r, x.resolved_by)}</p>
            </section>
          )}
          {(x.head || x.base) && (
            <details className="advanced">
              <summary>提交</summary>
              {x.head && txt("Head " + x.head, "meta")}
              {x.base && txt("Base " + x.base, "meta")}
            </details>
          )}
          {btn("编辑当前条目", () => onEdit(x), "primary")}
        </>
      ) : (
        <>
          <h2>条目详情</h2>
          <p className="muted">从清单选择一项，查看意见、关联 PR 和提交。</p>
        </>
      )}
    </aside>
  );
}
export { Queue, Readiness, Evidence, ReleaseHeader, Workflow, ItemInspector };
