import type { SensorHealth } from '../../types/sensorHealth';
import type { MarkState } from './Console';
import { bandLabel, classifyBand, type ParameterBand } from './thresholdBands';

export interface OverviewStatus {
  label: string;
  state: MarkState;
  provisional?: boolean;
}

export function overviewBand(value: number, band?: ParameterBand, settling = false): OverviewStatus {
  if (!Number.isFinite(value)) return { label: 'No reading', state: 'off' };
  if (!band) return { label: 'Waiting for saved thresholds', state: 'info' };
  const level = classifyBand(value, band);
  const label = bandLabel(level);
  const state = level === 'alert' ? 'alarm' : level === 'warning' ? 'warn' : 'ok';
  if (settling) {
    return { label: `${label} range · sensor settling`, state: level === 'normal' ? 'info' : state, provisional: true };
  }
  return { label, state };
}

const expectedUnit = { temperature: 'C', ph: 'pH', orp: 'mV', turbidity: 'NTU' };

export function overviewSensorStatus(
  value: number | null | undefined, source: SensorHealth | undefined, live: boolean, band?: ParameterBand,
): OverviewStatus {
  if (!live) return { label: 'No live data', state: 'off' };
  if (source?.health === 'STALE') return { label: 'Stale sample', state: 'off' };
  if (value == null || !Number.isFinite(value)) return { label: 'No reading', state: 'off' };
  if (!source) return { label: 'Sensor status unavailable', state: 'off' };
  if (source.communication === false) return { label: 'Sensor disconnected', state: 'off' };
  if (source.calibration !== 'CALIBRATED') return { label: 'Calibration required, not classified', state: 'trust' };
  if (!source.valid || source.measurementValid === false || (source.health !== 'VALID' && source.health !== 'UNSTABLE')) {
    return { label: `Reported, ${source.health.toLowerCase().replace(/_/g, ' ')}`, state: 'warn' };
  }
  if (source.unit !== expectedUnit[source.name]) return { label: 'Measurement unit unavailable or incompatible', state: 'trust' };
  return overviewBand(value, band, source.health === 'UNSTABLE' || source.stability !== 'STABLE');
}
