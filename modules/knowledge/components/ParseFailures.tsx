import { useEffect, useState } from 'react';
import type { KnowledgeDesktopApi } from '../contracts/knowledge-types';
import type { ExplorerResult } from '../contracts/explorer/explorer-types';

const advice: Record<string, string> = {
  ENCRYPTED_PDF: '请先解密文件，再重新扫描。',
  RESOURCE_LIMIT: '请先拆分文件，再重新扫描。',
  UNSUPPORTED_FORMAT: '请转换文件格式后重新扫描。',
  SOURCE_CHANGED: '原件已变更，请重新扫描。',
  UNSUPPORTED_ENCODING: '请转为 UTF-8 后重新扫描。',
};

export function ParseFailures({ api, folderId, revision, onRefresh }: {
  api: KnowledgeDesktopApi; folderId: string; revision: number; onRefresh: () => void;
}) {
  const [page, setPage] = useState<ExplorerResult | null>(null);
  const [offset, setOffset] = useState(0);
  const [error, setError] = useState('');
  const [pending, setPending] = useState('');
  useEffect(() => {
    let active = true;
    setError('');
    void api.browseExplorer({ folderId, failedOnly: true, offset, limit: 10 }).then(result => {
      if (!active) return;
      if (offset && offset >= result.total) setOffset(0);
      else setPage(result);
    }).catch(error => { if (active) { setPage(null); setError(String(error)); } });
    return () => { active = false; };
  }, [api, folderId, offset, revision]);
  useEffect(() => {
    if (!pending) return;
    let active = true;
    let timer: ReturnType<typeof setTimeout>;
    async function poll() {
      try {
        const status = await api.getStatus(pending);
        if (!active) return;
        if (status?.status === 'pending' || status?.status === 'processing') {
          timer = setTimeout(poll, 700);
        } else {
          setPending('');
          onRefresh();
        }
      } catch (error) {
        if (active) { setPending(''); setError(String(error)); }
      }
    }
    void poll();
    return () => { active = false; clearTimeout(timer); };
  }, [api, pending, onRefresh]);
  const [checking, setChecking] = useState(false);
  async function retry(hash: string) {
    setChecking(true);
    setError('');
    try {
      const status = await api.getStatus(hash);
      if (status?.status !== 'failed' || advice[status.errorCode || '']) { onRefresh(); return; }
      await api.parseFile(hash);
      setPending(hash);
    } catch (error) { setError(String(error)); }
    finally { setChecking(false); }
  }
  return <section aria-label="解析失败清单">
    {error && <p role="alert">{error}<button onClick={onRefresh}>重新读取</button></p>}
    {pending && <output>正在重新解析…</output>}
    {page?.total === 0 && <p>当前范围没有解析失败的文件。</p>}
    {page?.entries.map(entry => <div key={entry.folderId + entry.key}>
      <strong>{entry.path}</strong> · {entry.failure?.reason}
      {advice[entry.failure?.code || ''] || <button disabled={checking || !!pending || !entry.hash}
        onClick={() => void retry(entry.hash!)}>重试解析</button>}
    </div>)}
    {offset > 0 && <button onClick={() => setOffset(offset - 10)}>上一页失败文件</button>}
    {page && offset + 10 < page.total && <button onClick={() => setOffset(offset + 10)}>下一页失败文件</button>}
  </section>;
}
