/** Alerts list (server alerts for accounts, on-device alerts for guests). */
import { useEffect, useState } from 'react';
import { Link } from 'react-router';
import { toLocalDate, addDays } from '@nextwatt/shared';
import { errorMessage } from '../lib/api.ts';
import { dateOf, timeOf } from '../format.ts';
import { useApp, useToast } from '../state.tsx';
import { Button, Empty, ErrorState, Loading, Screen, TopBar } from '../ui/kit.tsx';
import { Icon } from '../ui/icons.tsx';
import type { AppAlert } from '../data/app-model.ts';
import { tr } from '../i18n.ts';

const LINK_LABEL: Record<string, string> = { '/tips': tr('ดูคำแนะนำ'), '/insights': tr('ดูการวิเคราะห์'), '/meter': tr('จดเลขมิเตอร์'), '/': tr('ดูหน้าหลัก'), '/bill': tr('ดูรายละเอียดค่าไฟ') };

export function Alerts() {
  const app = useApp();
  const toast = useToast();
  const [filter, setFilter] = useState<'all' | 'bill' | 'tip'>('all');
  useEffect(() => {
    void app.loadAlerts();
  }, [app]);
  const list = app.alertList;
  const shown = list.filter((a) => filter === 'all' || (filter === 'bill' ? a.kind === 'bill' || a.kind === 'reminder' : a.kind === 'tip'));
  const today = toLocalDate(Date.now());
  const yesterday = addDays(today, -1);
  const groups: { title: string; items: AppAlert[] }[] = [
    { title: tr('วันนี้'), items: shown.filter((a) => toLocalDate(a.createdAt) === today) },
    { title: tr('เมื่อวาน'), items: shown.filter((a) => toLocalDate(a.createdAt) === yesterday) },
    { title: tr('ก่อนหน้านี้'), items: shown.filter((a) => toLocalDate(a.createdAt) < yesterday) },
  ].filter((g) => g.items.length);
  const unread = list.some((a) => !a.read);
  const loading = !app.isGuest && app.alerts.loading && !app.alerts.fetchedAt && list.length === 0;
  const failed = !app.isGuest && !!app.alerts.error && list.length === 0;
  const homeName = (id: string | null) => (app.db.homes().length > 1 ? app.db.home(id)?.data.name : null);
  return (
    <Screen>
      <TopBar
        back="/"
        title={tr('การแจ้งเตือน')}
        end={
          unread && (
            <button type="button" className="text-btn" onClick={() => void app.markAlertsRead().catch((e) => toast(errorMessage(e), 'error'))}>
              
              {tr('อ่านทั้งหมดแล้ว')}
            </button>
          )
        }
      />
      {loading ? (
        <Loading label={tr('กำลังโหลดการแจ้งเตือน…')} />
      ) : failed ? (
        <ErrorState title={tr('โหลดการแจ้งเตือนไม่สำเร็จ')} body={tr('ตรวจสอบการเชื่อมต่อ แล้วลองอีกครั้ง')} onRetry={() => void app.loadAlerts()} busy={app.alerts.loading} />
      ) : list.length === 0 ? (
        <Empty icon="bell" title={tr('ยังไม่มีการแจ้งเตือน')} action={<Link to="/settings" className="btn ghost">{tr('ตั้งค่าการแจ้งเตือน')}</Link>}>
          
          {tr('เราจะแจ้งเมื่อค่าไฟใกล้เกินเป้า ถึงเวลาจดมิเตอร์ หรือมีคำแนะนำใหม่')}
        </Empty>
      ) : (
        <>
          {app.alerts.error && !app.isGuest && <p className="hint">{tr('แสดงรายการที่บันทึกไว้ในเครื่อง (')}{app.alerts.error})</p>}
          <div className="chips" role="group" aria-label={tr('กรองการแจ้งเตือน')}>
            {(
              [
                ['all', tr('ทั้งหมด')],
                ['bill', tr('ค่าไฟ')],
                ['tip', tr('คำแนะนำ')],
              ] as const
            ).map(([k, l]) => (
              <button key={k} type="button" className="chip" aria-pressed={filter === k} onClick={() => setFilter(k)}>
                {l}
              </button>
            ))}
          </div>
          {groups.length === 0 && <p className="hint center">{tr('ไม่มีการแจ้งเตือนในหมวดนี้')}</p>}
          {groups.map((g) => (
            <section key={g.title} className="stack" aria-label={g.title}>
              <h2 className="small muted" style={{ fontWeight: 500 }}>{g.title}</h2>
              {g.items.map((a) => (
                <article key={a.id} className="card compact" style={{ borderColor: a.read ? undefined : 'rgba(201,180,110,0.45)' }}>
                  <div className="row" style={{ alignItems: 'flex-start' }}>
                    <span aria-hidden style={{ flex: '0 0 36px', height: 36, borderRadius: 12, background: 'rgba(243,205,122,0.14)', color: 'var(--accent)', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
                      <Icon name={a.kind === 'tip' ? 'bulb' : a.kind === 'reminder' ? 'gauge' : 'bolt'} size={20} />
                    </span>
                    <div className="grow stack tight" style={{ gap: 3 }}>
                      <h3 style={{ fontSize: 15, fontWeight: 600 }}>
                        {tr(a.titleTh)}
                        {!a.read && <span className="sr-only">  {tr('ยังไม่ได้อ่าน')}</span>}
                      </h3>
                      <p className="small sub" style={{ lineHeight: 1.5 }}>{tr(a.bodyTh)}</p>
                      <span className="tiny muted">{homeName(a.homeId) ? `${homeName(a.homeId)} · ` : ''}{g.title === tr('ก่อนหน้านี้') ? dateOf(a.createdAt) : timeOf(a.createdAt)}</span>
                      {a.link && (
                        <Link
                          to={a.link}
                          style={{ fontSize: 14, fontWeight: 500, padding: '6px 0', alignSelf: 'flex-start' }}
                          onClick={() => {
                            if (a.homeId && app.db.home(a.homeId)) void app.db.setMeta({ currentHomeId: a.homeId });
                            if (!a.read) void app.markAlertsRead([a.id]).catch(() => undefined);
                          }}
                        >
                          {LINK_LABEL[a.link] ?? tr('ดูรายละเอียด')}
                        </Link>
                      )}
                    </div>
                    {!a.read && <span aria-hidden style={{ width: 8, height: 8, borderRadius: 4, background: 'var(--accent)', marginTop: 6 }} />}
                  </div>
                </article>
              ))}
            </section>
          ))}
          {!app.isGuest && <Button kind="ghost" onClick={() => void app.loadAlerts()} busy={app.alerts.loading} disabled={!app.conn.state.online}>{tr('รีเฟรช')}</Button>}
        </>
      )}
    </Screen>
  );
}
