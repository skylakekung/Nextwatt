/** Terms of use and privacy policy (bundled for offline reading). */
import { Navigate, useParams } from 'react-router';
import { DRAFT_NOTICE, PRIVACY, TERMS } from '@nextwatt/shared/legal';
import { date } from '../format.ts';
import { useApp } from '../state.tsx';
import { openExternal } from '../lib/device.ts';
import { Banner, Screen, TopBar } from '../ui/kit.tsx';

export function Legal() {
  const { doc } = useParams();
  const app = useApp();
  const d = doc === 'terms' ? TERMS : doc === 'privacy' ? PRIVACY : null;
  if (!d) return <Navigate to="/" replace />;
  return (
    <Screen label={d.title}>
      <TopBar back title={doc === 'terms' ? 'ข้อกำหนดการใช้งาน' : 'นโยบายความเป็นส่วนตัว'} />
      <article className="legal">
        <h1 style={{ fontSize: 22, margin: 0 }}>{d.title}</h1>
        <p className="tiny muted">ฉบับ {d.version} · มีผลตั้งแต่ {date(d.effectiveDate)}</p>
        <Banner kind="warn">{DRAFT_NOTICE}</Banner>
        {d.intro && <p>{d.intro}</p>}
        {d.sections.map((s) => (
          <section key={s.heading}>
            <h2>{s.heading}</h2>
            {s.items.length === 1 ? <p>{s.items[0]}</p> : <ul>{s.items.map((i) => <li key={i}>{i}</li>)}</ul>}
          </section>
        ))}
      </article>
      <button type="button" className="text-btn" onClick={() => void openExternal(`${app.api.opts.baseUrl}/legal/${doc}`)}>เปิดฉบับบนเว็บ</button>
    </Screen>
  );
}
