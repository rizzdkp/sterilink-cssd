import type { Metadata } from 'next';
import { ActionForm, SubmitButton } from '@/components/cssd/action-form';
import { AdminNav } from '@/components/cssd/admin-nav';
import { NoAccess } from '@/components/cssd/no-access';
import { PageHeader } from '@/components/cssd/page-header';
import { DeviceFitnessTag, StepOutcomeTag } from '@/components/cssd/status-tag';
import type { SterilizationMethod } from '@/generated/prisma/enums';
import { METHOD_LABEL, formatDate, formatTime } from '@/lib/format';
import { deviceMaintenanceAction, deviceStatusAction, saveDeviceAction, saveLocationAction, saveUnitAction } from '@/server/actions';
import type { ActionResult } from '@/server/actions';
import { getPlacesAdmin } from '@/server/admin-data';
import { can, getActor } from '@/server/identity';
import { DeviceFields } from './device-fields';

export const metadata: Metadata = { title: 'Unit, rak, mesin' };

type FormAction = (previous: ActionResult, form: FormData) => Promise<ActionResult>;

interface Item {
  id: string;
  code: string;
  name: string;
  active: boolean;
}

interface DeviceItem extends Item {
  method: SterilizationMethod;
  requiresBowieDick: boolean;
}

/** Daftar master sederhana: tambah di atas, ubah per baris. */
function MasterSection({ id, title, noun, items, action }: { id: string; title: string; noun: string; items: Item[]; action: FormAction }) {
  return (
    <section className="card" aria-labelledby={id}>
      <h2 id={id}>
        {title} ({items.length})
      </h2>
      <ActionForm action={action} className="inline-form">
        <label className="field">
          <span>Kode {noun}</span>
          <input name="code" required maxLength={20} autoCapitalize="characters" autoComplete="off" spellCheck={false} />
        </label>
        <label className="field field--grow">
          <span>Nama {noun}</span>
          <input name="name" required minLength={2} maxLength={80} />
        </label>
        <div className="inline-form__buttons">
          <SubmitButton>Tambah {noun}</SubmitButton>
        </div>
      </ActionForm>
      {items.length > 0 ? (
        <ul className="admin-list">
          {items.map((item) => (
            <li key={item.id} className="admin-row">
              <ActionForm action={action} className="inline-form" resetOnSuccess={false}>
                <input type="hidden" name="id" value={item.id} />
                <label className="field">
                  <span>Kode</span>
                  <input name="code" defaultValue={item.code} required maxLength={20} autoCapitalize="characters" spellCheck={false} />
                </label>
                <label className="field field--grow">
                  <span>Nama</span>
                  <input name="name" defaultValue={item.name} required minLength={2} maxLength={80} />
                </label>
                <label className="check">
                  <input type="checkbox" name="active" defaultChecked={item.active} />
                  Aktif
                </label>
                <div className="inline-form__buttons">
                  <SubmitButton variant="ghost">Simpan {item.code}</SubmitButton>
                </div>
              </ActionForm>
            </li>
          ))}
        </ul>
      ) : null}
    </section>
  );
}

/** Master mesin sterilisasi beserta penanda wajib uji Bowie-Dick harian untuk mesin uap. */
function DevicesSection({ devices }: { devices: DeviceItem[] }) {
  return (
    <section className="card" aria-labelledby="mesin-judul">
      <h2 id="mesin-judul">Mesin sterilisasi ({devices.length})</h2>
      <p className="muted">Penanda wajib uji Bowie-Dick harian hanya untuk mesin uap dan ditetapkan rumah sakit sesuai SOP.</p>
      <ActionForm action={saveDeviceAction} className="inline-form">
        <label className="field">
          <span>Kode mesin</span>
          <input name="code" required maxLength={20} autoCapitalize="characters" autoComplete="off" spellCheck={false} />
        </label>
        <label className="field field--grow">
          <span>Nama mesin</span>
          <input name="name" required minLength={2} maxLength={80} />
        </label>
        <DeviceFields />
        <div className="inline-form__buttons">
          <SubmitButton>Tambah mesin</SubmitButton>
        </div>
      </ActionForm>
      {devices.length > 0 ? (
        <ul className="admin-list">
          {devices.map((device) => (
            <li key={device.id} className="admin-row">
              <ActionForm action={saveDeviceAction} className="inline-form" resetOnSuccess={false}>
                <input type="hidden" name="id" value={device.id} />
                <label className="field">
                  <span>Kode</span>
                  <input name="code" defaultValue={device.code} required maxLength={20} autoCapitalize="characters" spellCheck={false} />
                </label>
                <label className="field field--grow">
                  <span>Nama</span>
                  <input name="name" defaultValue={device.name} required minLength={2} maxLength={80} />
                </label>
                <DeviceFields
                  key={`${device.id}-${device.method}-${device.requiresBowieDick}`}
                  initialMethod={device.method}
                  initialRequiresBowieDick={device.requiresBowieDick}
                />
                <label className="check">
                  <input type="checkbox" name="active" defaultChecked={device.active} />
                  Aktif
                </label>
                <div className="inline-form__buttons">
                  <SubmitButton variant="ghost">Simpan {device.code}</SubmitButton>
                </div>
              </ActionForm>
            </li>
          ))}
        </ul>
      ) : null}
    </section>
  );
}

export default async function PlacesPage() {
  const actor = await getActor();
  if (!actor || !can(actor, 'master:manage')) return <NoAccess />;
  const { units, locations, devices, maintenances, latestOutageMaintenance } = await getPlacesAdmin(actor);
  const fmt = (date: Date) => `${formatDate(date.toISOString(), actor.timeZone)}, ${formatTime(date.toISOString(), actor.timeZone)}`;

  return (
    <>
      <PageHeader
        actor={actor}
        crumbs={['SIMRS', 'CSSD', 'Master', 'Unit, rak, mesin']}
        title="Unit, rak, mesin"
        description="Unit pengguna yang meminta dan menerima set, rak penyimpanan steril, dan mesin sterilisasi beserta kelayakannya."
      />
      <AdminNav active="places" />
      <div className="stack">
        <MasterSection id="unit-judul" title="Unit pengguna" noun="unit" items={units} action={saveUnitAction} />
        <MasterSection id="rak-judul" title="Rak penyimpanan steril" noun="rak" items={locations} action={saveLocationAction} />
        <DevicesSection devices={devices} />

        {devices.some((device) => device.active) ? (
          <section className="card" aria-labelledby="kelayakan-judul">
            <h2 id="kelayakan-judul">Kelayakan mesin</h2>
            <p className="muted">
              Mesin tidak layak pakai tidak bisa dipilih untuk muatan. Untuk menandainya layak pakai lagi, catat pemeliharaan dan
              kualifikasi ulang yang lulus lebih dulu.
            </p>
            <ul className="admin-list">
              {devices
                .filter((device) => device.active)
                .map((device) => {
                  const currentMaintenance = latestOutageMaintenance[device.id] ?? null;
                  return (
                    <li key={device.id} className="handover__line">
                      <span className="handover__package">
                        <span className="strong num">{device.code}</span>
                        <span className="muted">
                          {device.name}, {METHOD_LABEL[device.method]}
                          {device.requiresBowieDick ? ' · Wajib uji Bowie-Dick harian' : ''}
                        </span>
                      </span>
                      <DeviceFitnessTag status={device.status} />
                      {device.status === 'OUT_OF_SERVICE' ? (
                        <div className="device-outage">
                          <h3>Pemeliharaan dan kualifikasi ulang</h3>
                          {!currentMaintenance ? (
                            <p className="hint-hold">
                              Belum ada catatan pemeliharaan untuk gangguan ini. Catat pekerjaan dan kualifikasi ulang yang lulus sebelum
                              menandai mesin layak pakai.
                            </p>
                          ) : currentMaintenance.qualificationOutcome === 'FAIL' ? (
                            <p className="hint-hold">
                              Kualifikasi ulang terakhir gagal ({currentMaintenance.qualificationCycles} siklus,{' '}
                              {fmt(currentMaintenance.recordedAt)}). Ulangi pemeliharaan dan catat hasil lulus.
                            </p>
                          ) : (
                            <p className="muted">
                              Kualifikasi ulang terakhir lulus ({currentMaintenance.qualificationCycles} siklus,{' '}
                              {fmt(currentMaintenance.recordedAt)} oleh {currentMaintenance.recordedByName}). Mesin dapat ditandai layak
                              pakai.
                            </p>
                          )}
                          <ActionForm action={deviceMaintenanceAction} className="inline-form">
                            <input type="hidden" name="deviceId" value={device.id} />
                            <label className="field field--grow">
                              <span>Pekerjaan pemeliharaan</span>
                              <input
                                name="workDone"
                                required
                                minLength={3}
                                maxLength={500}
                                placeholder="Contoh: ganti gasket pintu dan kalibrasi sensor"
                              />
                            </label>
                            <label className="field field--count">
                              <span>Jumlah siklus kualifikasi</span>
                              <input name="qualificationCycles" type="number" min={1} max={99} step={1} required />
                            </label>
                            <label className="field">
                              <span>Hasil kualifikasi ulang</span>
                              <select name="qualificationOutcome" defaultValue="" required>
                                <option value="" disabled>
                                  Pilih hasil
                                </option>
                                <option value="PASS">Lulus</option>
                                <option value="FAIL">Gagal</option>
                              </select>
                            </label>
                            <label className="field field--grow">
                              <span>Catatan pemeliharaan (opsional)</span>
                              <input name="note" maxLength={500} placeholder="Rujukan laporan teknisi atau temuan" />
                            </label>
                            <div className="inline-form__buttons">
                              <SubmitButton variant="secondary">Catat pemeliharaan</SubmitButton>
                            </div>
                          </ActionForm>
                        </div>
                      ) : null}
                      <ActionForm action={deviceStatusAction} className="inline-form">
                        <input type="hidden" name="deviceId" value={device.id} />
                        <input type="hidden" name="status" value={device.status === 'ACTIVE' ? 'OUT_OF_SERVICE' : 'ACTIVE'} />
                        <label className="field field--grow">
                          <span>Alasan</span>
                          <input name="reason" required minLength={3} maxLength={200} />
                        </label>
                        <div className="inline-form__buttons">
                          <SubmitButton variant={device.status === 'ACTIVE' ? 'danger' : 'secondary'}>
                            {device.status === 'ACTIVE' ? 'Tandai tidak layak' : 'Tandai layak pakai'}
                          </SubmitButton>
                        </div>
                      </ActionForm>
                    </li>
                  );
                })}
            </ul>

            <h3 id="riwayat-pemeliharaan-judul">Riwayat pemeliharaan</h3>
            {maintenances.length === 0 ? (
              <p className="muted">Belum ada catatan pemeliharaan mesin.</p>
            ) : (
              <div className="scroll-x" tabIndex={0} role="region" aria-labelledby="riwayat-pemeliharaan-judul">
                <table className="plain-table">
                  <thead>
                    <tr>
                      <th scope="col">Waktu</th>
                      <th scope="col">Mesin</th>
                      <th scope="col">Pekerjaan</th>
                      <th scope="col">Siklus kualifikasi</th>
                      <th scope="col">Hasil</th>
                      <th scope="col">Pelaku</th>
                      <th scope="col">Catatan</th>
                    </tr>
                  </thead>
                  <tbody>
                    {maintenances.map((item) => (
                      <tr key={item.id}>
                        <td className="num nowrap">{fmt(item.recordedAt)}</td>
                        <th scope="row" className="num">
                          {item.deviceCode}
                        </th>
                        <td>{item.workDone}</td>
                        <td className="num nowrap">{item.qualificationCycles} siklus</td>
                        <td>
                          <StepOutcomeTag outcome={item.qualificationOutcome} />
                        </td>
                        <td>{item.recordedByName}</td>
                        <td>{item.note ?? '-'}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </section>
        ) : null}
      </div>
    </>
  );
}
