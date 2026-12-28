import { useEffect, useRef, useState } from "react";
import { ChevronLeft, ChevronRight, Send } from "lucide-react";
import { monday, shiftDay } from "../../shared/planning";
import { useAuth } from "../auth/AuthContext";
import type { User } from "../types";
import { Sheet } from "./DuskNav";
import { isNetworkUnavailable } from "../lib/api";

import { reportDraft, type Review } from "./reportDraft";
export function WorkReport({ today, user, close }: { today: string; user: User; close: () => void }) {
  const { api } = useAuth();
  const [weekly, setWeekly] = useState(false);
  const [cursor, move] = useState(today);
  const from = weekly ? monday(cursor) : cursor,
    to = weekly ? shiftDay(from, 6) : cursor;
  const period = weekly ? "周报" : "日报",
    dates = from === to ? from : from + " 至 " + to;
  const header = period + " · " + dates + "\n";
  const [contacts, load] = useState<User[]>([]),
    [selected, choose] = useState("");
  const [issue, warn] = useState(""),
    [error, fail] = useState(""),
    [readError, readFail] = useState("");
  const [saving, wait] = useState(false),
    [ready, loaded] = useState(false);
  const [revision, retry] = useState(0);
  const [original, keep] = useState("");
  const [partial, flag] = useState(false);
  const [text, edit] = useState(""),
    [copied, copy] = useState("");
  const drafts = useRef(new Map<string, string>());
  const [sent, mark] = useState<string[]>([]);
  const body = header + text.trim(),
    key = selected + "\n" + body;
  const recipient = contacts.find((c) => c.id === selected);
  useEffect(() => {
    let active = true;
    warn("");
    api<{ contacts: { user: User }[] }>("/api/contacts", { headers: { "X-Tongpin-Account": user.id } })
      .then((result) => {
        if (!active) return;
        const bosses = result.contacts
          .map((c) => c.user)
          .filter((u) => u.status === "active" && u.role === "boss" && u.id !== user.id);
        load(bosses);
        choose(bosses.length === 1 ? bosses[0].id : "");
        if (!bosses.length) warn("请先在通讯录添加老板");
      })
      .catch(() => {
        if (active) warn("通讯录暂时不可用");
      });
    return () => {
      active = false;
    };
  }, [api, user.id, revision]);
  useEffect(() => {
    let active = true;
    edit("");
    loaded(false);
    fail("");
    readFail("");
    copy("");
    api<Review>("/api/tasks/report?from=" + from + "&to=" + to, { headers: { "X-Tongpin-Account": user.id } })
      .then((result) => {
        if (!active) return;
        const { full, summary } = reportDraft(result, header);
        keep(full === summary ? "" : full);
        flag(!!result.incomplete);
        edit(drafts.current.get(header) ?? summary);
        loaded(true);
      })
      .catch(() => {
        if (active) readFail("汇报数据读取失败");
      });
    return () => {
      active = false;
    };
  }, [api, user.id, from, to, header, revision]);
  async function send() {
    if (saving || !recipient || !ready || !text.trim() || body.length > 500 || sent.includes(key)) return;
    wait(true);
    fail("");
    try {
      const { message } = await api<{ message: { id: string; recipientId: string } }>(
        "/api/contacts/" + recipient.id + "/report",
        {
          method: "POST",
          headers: { "X-Tongpin-Account": user.id },
          body: JSON.stringify({ body, mode: "normal" }),
        },
      );
      if (!message?.id || message.recipientId !== recipient.id) throw new Error("发送结果未确认，请查看通讯录");
      mark((current) => [...current, key]);
    } catch (e) {
      fail(
        isNetworkUnavailable(e)
          ? "发送结果未确认，请先查看通讯录"
          : e instanceof Error
            ? e.message
            : "发送失败",
      );
    } finally {
      wait(false);
    }
  }
  return (
    <Sheet
      title="工作汇报"
      close={() => {
        if (!saving) close();
      }}
      kind="tp-report-sheet"
    >
      <div className="tp-report">
        <fieldset disabled={saving}>
          <div className="tp-toolbar">
            <div className="tp-switch">
              {["日报", "周报"].map((label, i) => (
                <button key={label} aria-pressed={weekly === !!i} onClick={() => setWeekly(!!i)}>
                  {label}
                </button>
              ))}
            </div>
            <button aria-label="上一期" onClick={() => move(shiftDay(cursor, weekly ? -7 : -1))}>
              <ChevronLeft size={16} />
            </button>
            <span>{dates}</span>
            <button
              aria-label="下一期"
              disabled={to >= today}
              onClick={() =>
                move(shiftDay(cursor, weekly ? 7 : 1) > today ? today : shiftDay(cursor, weekly ? 7 : 1))
              }
            >
              <ChevronRight size={16} />
            </button>
          </div>
          {readError ? (
            <p role="alert">
              {readError} <button onClick={() => retry((n) => n + 1)}>重试</button>
            </p>
          ) : (
            <textarea
              aria-label="汇报内容"
              placeholder={ready ? "本期暂无任务，可填写工作进展" : "正在整理任务…"}
              value={text}
              disabled={!ready}
              onChange={(e) => {
                edit(e.target.value);
                drafts.current.set(header, e.target.value);
                fail("");
                copy("");
              }}
            />
          )}
          {original && ready && (
            <details className="tp-full">
              <summary>已精简 · 查看完整记录</summary>
              <pre>{original}</pre>
              <button
                onClick={() =>
                  navigator.clipboard
                    .writeText(header + original)
                    .then(() => copy("record"))
                    .catch(() => fail("复制失败，请手动复制"))
                }
              >
                {copied === "record" ? "已复制" : "复制完整记录"}
              </button>
            </details>
          )}
          <div className="tp-recipient">
            <label>
              发给
              <select
                value={selected}
                aria-label="收件人"
                onChange={(e) => {
                  choose(e.target.value);
                  fail("");
                }}
              >
                <option value="">选择老板</option>
                {contacts.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name + " · " + c.email}
                  </option>
                ))}
              </select>
            </label>
            <small data-over={body.length > 500}>{body.length}/500</small>
          </div>
          {partial && ready && <p>部分旧任务缺少记录，请核对后发送</p>}
          {issue && (
            <p>
              {issue} <button onClick={() => retry((n) => n + 1)}>刷新</button>
            </p>
          )}
          {error && <p role="alert">{error}</p>}
          {body.length > 500 && <p role="alert">超过私信字数上限，请精简后发送</p>}
          <footer>
            <button
              disabled={!ready || !text.trim()}
              onClick={() =>
                navigator.clipboard
                  .writeText(body)
                  .then(() => copy("draft"))
                  .catch(() => fail("复制失败，请手动复制"))
              }
            >
              {copied === "draft" ? "已复制" : "复制汇报"}
            </button>
            <button
              className="tp-primary"
              onClick={send}
              disabled={
                !ready || !text.trim() || !recipient || saving || body.length > 500 || sent.includes(key)
              }
            >
              <Send size={15} />
              {saving ? "发送中…" : sent.includes(key) ? "已发送" : "发送给老板"}
            </button>
          </footer>
        </fieldset>
      </div>
    </Sheet>
  );
}
