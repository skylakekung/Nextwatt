/** UI behaviour in jsdom: offline/no-data states and destructive confirmations. */
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import { MemoryRouter } from 'react-router';
import type { HomeData } from '@nextwatt/shared';
import { AppRoutes } from '../src/App.tsx';
import { presetAppliance } from '../src/data/actions.ts';
import { AppModel } from '../src/data/app-model.ts';
import { Connectivity } from '../src/lib/connectivity.ts';
import { MemoryKV } from '../src/lib/kv.ts';
import { MemorySecretStore } from '../src/lib/secure.ts';
import { AppProvider } from '../src/state.tsx';

const HOME: HomeData = {
  name: 'บ้านทดลอง', type: 'house', province: 'BKK', provider: 'MEA', tariffPlan: 'normal', meterClass: 'standard', meterReadDay: 20,
  target: null, alertPercent: 80, alertPercentEnabled: true, alertForecastEnabled: true, readingReminderDays: null,
};
const offlineFetch = (async () => {
  throw new TypeError('Failed to fetch');
}) as typeof fetch;

async function guestApp(path: string, homes = 1, withAppliance = false) {
  const m = new AppModel({ kv: new MemoryKV(), secrets: new MemorySecretStore(), baseUrl: 'https://api.nextwatt.test', fetchImpl: offlineFetch, connectivity: new Connectivity() });
  await m.init();
  await m.startGuest();
  for (let i = 0; i < homes; i++) {
    const h = await m.guest.createHome({ ...HOME, name: `บ้าน ${i + 1}` });
    if (withAppliance) await m.guest.upsert(h.id, 'appliance', presetAppliance('ac', 1, null));
  }
  render(
    <AppProvider model={m}>
      <MemoryRouter initialEntries={[path]}>
        <AppRoutes />
      </MemoryRouter>
    </AppProvider>,
  );
  return m;
}
afterEach(cleanup);

describe('screens', () => {
  it('without downloaded tariff data the forecast says it cannot calculate baht (never a made-up number)', async () => {
    await guestApp('/', 1, true);
    expect(await screen.findAllByText('ยังคำนวณค่าไฟเป็นเงินบาทไม่ได้')).not.toHaveLength(0);
    expect(screen.queryByText(/^฿\d/)).toBeNull();
  });

  it('deleting a home asks for confirmation first, and cancelling keeps it', async () => {
    const m = await guestApp('/homes', 2);
    const id = m.guest.homes()[1].id;
    cleanup();
    render(
      <AppProvider model={m}>
        <MemoryRouter initialEntries={[`/homes/${id}`]}>
          <AppRoutes />
        </MemoryRouter>
      </AppProvider>,
    );
    fireEvent.click(await screen.findByRole('button', { name: /ลบบ้านนี้/ }));
    const dialog = await screen.findByRole('alertdialog');
    expect(dialog.textContent).toContain('กู้คืนไม่ได้');
    fireEvent.click(within(dialog).getAllByRole('button', { name: 'ยกเลิก' }).at(-1)!);
    expect(m.guest.homes()).toHaveLength(2);
    fireEvent.click(screen.getByRole('button', { name: /ลบบ้านนี้/ }));
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'ลบบ้านถาวร' }));
    });
    await waitFor(() => expect(m.guest.homes()).toHaveLength(1));
  });

  it('the last remaining home cannot be deleted', async () => {
    const m = await guestApp('/homes', 1);
    cleanup();
    render(
      <AppProvider model={m}>
        <MemoryRouter initialEntries={[`/homes/${m.guest.homes()[0].id}`]}>
          <AppRoutes />
        </MemoryRouter>
      </AppProvider>,
    );
    expect(((await screen.findByRole('button', { name: /ลบบ้านนี้/ })) as HTMLButtonElement).disabled).toBe(true);
  });

  it('signed-out users are sent to the welcome screen from app routes', async () => {
    const m = new AppModel({ kv: new MemoryKV(), secrets: new MemorySecretStore(), baseUrl: 'https://api.nextwatt.test', fetchImpl: offlineFetch, connectivity: new Connectivity() });
    await m.init();
    render(
      <AppProvider model={m}>
        <MemoryRouter initialEntries={['/appliances']}>
          <AppRoutes />
        </MemoryRouter>
      </AppProvider>,
    );
    expect(await screen.findByRole('button', { name: 'ใช้งานแบบผู้เยี่ยมชม' })).toBeTruthy();
  });
});
