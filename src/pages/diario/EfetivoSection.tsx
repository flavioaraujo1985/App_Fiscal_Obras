import { CloudRain, RefreshCw, Sun } from 'lucide-react';
import { useCallback, useEffect, useRef, useState } from 'react';
import { api } from '../../services/api';
import { useFiscalStore } from '../../store/useFiscalStore';
import type { Contrato, DiarioObra } from '../../types';

type ClimaPayload = DiarioObra['clima'];

function descreverWeatherCode(code?: number, chuva?: boolean): string {
  if (chuva) {
    if (code === 95 || code === 96 || code === 99) {
      return 'Ocorrência de chuva com trovoadas.';
    }
    if (code === 51 || code === 53 || code === 55) {
      return 'Ocorrência de garoa/chuva fraca no local.';
    }
    return 'Ocorrência de chuva registrada na região da obra.';
  }
  switch (code) {
    case 0:
      return 'Céu limpo e condição climática estável.';
    case 1:
    case 2:
      return 'Parcialmente nublado; condição climática estável.';
    case 3:
      return 'Céu encoberto / nublado, sem chuva no momento.';
    case 45:
    case 48:
      return 'Neblina / nevoeiro na região.';
    default:
      return 'Condição climática estável.';
  }
}

function obterCoordenadasFallback(contrato: Contrato): { lat: number; lng: number } {
  const lat = Number(contrato.latitude);
  const lng = Number(contrato.longitude);
  if (Number.isFinite(lat) && Number.isFinite(lng) && (lat !== 0 || lng !== 0)) {
    return { lat, lng };
  }
  return { lat: -7.2306, lng: -35.8811 };
}

function obterCoordenadasAtuais(
  contrato: Contrato
): Promise<{ lat: number; lng: number; origem: 'GPS' | 'OBRA' }> {
  const fallback = obterCoordenadasFallback(contrato);

  if (typeof navigator === 'undefined' || !navigator.geolocation) {
    return Promise.resolve({ ...fallback, origem: 'OBRA' });
  }

  return new Promise((resolve) => {
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        resolve({
          lat: Number(pos.coords.latitude.toFixed(6)),
          lng: Number(pos.coords.longitude.toFixed(6)),
          origem: 'GPS',
        });
      },
      () => {
        resolve({ ...fallback, origem: 'OBRA' });
      },
      { enableHighAccuracy: true, timeout: 4500, maximumAge: 60000 }
    );
  });
}

async function consultarOpenMeteoDireto(
  lat: number,
  lng: number,
  atual: ClimaPayload
): Promise<ClimaPayload> {
  const url =
    `https://api.open-meteo.com/v1/forecast` +
    `?latitude=${encodeURIComponent(lat)}` +
    `&longitude=${encodeURIComponent(lng)}` +
    `&current=temperature_2m,relative_humidity_2m,wind_speed_10m,rain,showers,weather_code` +
    `&timezone=auto`;

  const controller = new AbortController();
  const timer = window.setTimeout(() => controller.abort(), 8000);

  let resp: Response;
  try {
    resp = await fetch(url, { signal: controller.signal });
  } finally {
    window.clearTimeout(timer);
  }

  if (!resp.ok) {
    throw new Error(`Open-Meteo HTTP ${resp.status}`);
  }

  const data = (await resp.json()) as {
    current?: {
      temperature_2m?: number;
      relative_humidity_2m?: number;
      wind_speed_10m?: number;
      rain?: number;
      showers?: number;
      weather_code?: number;
    };
  };

  const curr = data.current;
  if (!curr || typeof curr.temperature_2m !== 'number') {
    throw new Error('Resposta meteorológica sem dados atuais.');
  }

  const chuva =
    Number(curr.rain ?? 0) > 0 ||
    Number(curr.showers ?? 0) > 0 ||
    [51, 53, 55, 61, 63, 65, 80, 81, 82, 95, 96, 99].includes(Number(curr.weather_code ?? -1));

  return {
    ...atual,
    temperatura: Math.round(curr.temperature_2m),
    umidade:
      typeof curr.relative_humidity_2m === 'number'
        ? Math.round(curr.relative_humidity_2m)
        : atual.umidade,
    velocidadeVento:
      typeof curr.wind_speed_10m === 'number'
        ? Math.round(curr.wind_speed_10m)
        : atual.velocidadeVento,
    chuva,
    observacao: descreverWeatherCode(curr.weather_code, chuva),
  };
}

function climaPrecisaPreenchimentoAutomatico(clima?: ClimaPayload): boolean {
  if (!clima) return true;
  const semTemp = !clima.temperatura || clima.temperatura === 0;
  const semUmidade = !clima.umidade || clima.umidade === 0;
  const semVento = !clima.velocidadeVento || clima.velocidadeVento === 0;
  const semObs = !clima.observacao || !clima.observacao.trim();
  return (semTemp && semUmidade && semVento) || semObs;
}

export default function ClimaSection({
  diario,
  contrato,
}: {
  diario: DiarioObra;
  contrato: Contrato;
}) {
  const { updateDiario, pushToast } = useFiscalStore();
  const [fetching, setFetching] = useState(false);
  const autoConsultadoRef = useRef<Set<string>>(new Set());

  const executarConsultaClima = useCallback(
    async (silenciosoEmErro: boolean) => {
      setFetching(true);
      try {
        const coords = await obterCoordenadasAtuais(contrato);
        let climaAtualizado: ClimaPayload | null = null;
        let fonteLabel = 'Open-Meteo';

        try {
          const viaBackend = await api.getClima(coords.lat, coords.lng);
          if (viaBackend && typeof viaBackend.temperatura === 'number') {
            climaAtualizado = {
              ...diario.clima,
              ...viaBackend,
            };
            fonteLabel = '/api/clima';
          }
        } catch {
          // Fallback direto para serviço meteorológico público no navegador
        }

        if (!climaAtualizado) {
          climaAtualizado = await consultarOpenMeteoDireto(coords.lat, coords.lng, diario.clima);
        }

        await updateDiario(diario.id, { clima: climaAtualizado });
        pushToast(
          'success',
          `Clima preenchido automaticamente via ${fonteLabel} (${coords.origem}).`
        );
      } catch {
        if (!silenciosoEmErro) {
          pushToast('error', 'Não foi possível consultar o serviço meteorológico.');
        }
      } finally {
        setFetching(false);
      }
    },
    [contrato, diario.clima, diario.id, pushToast, updateDiario]
  );

  useEffect(() => {
    if (autoConsultadoRef.current.has(diario.id)) return;
    if (!climaPrecisaPreenchimentoAutomatico(diario.clima)) return;

    autoConsultadoRef.current.add(diario.id);
    void executarConsultaClima(true);
  }, [diario.id, diario.clima, executarConsultaClima]);

  return (
    <div className="bg-white border border-slate-200 rounded-lg p-5 space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2">
          {diario.clima.chuva ? (
            <CloudRain className="w-5 h-5 text-[#004A8F]" />
          ) : (
            <Sun className="w-5 h-5 text-amber-500" />
          )}
          <h3 className="text-base font-semibold text-slate-900">Condições Climáticas</h3>
        </div>
        <button
          type="button"
          onClick={() => void executarConsultaClima(false)}
          disabled={fetching}
          className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-[#004A8F] bg-blue-50 border border-blue-200 rounded-md hover:bg-blue-100 disabled:opacity-50"
        >
          <RefreshCw className={`w-3.5 h-3.5 ${fetching ? 'animate-spin' : ''}`} />
          <span>{fetching ? 'Consultando...' : 'Consultar Clima GPS'}</span>
        </button>
      </div>

      <div className="grid grid-cols-2 sm:grid-cols-4 gap-4">
        <div>
          <label className="block text-xs text-slate-500 mb-1">Temperatura (°C)</label>
          <input
            type="number"
            value={diario.clima.temperatura}
            onChange={(e) =>
              updateDiario(diario.id, {
                clima: { ...diario.clima, temperatura: Number(e.target.value) },
              })
            }
            className="w-full px-3 py-2 text-sm font-mono tabular-nums border border-slate-300 rounded-md"
          />
        </div>
        <div>
          <label className="block text-xs text-slate-500 mb-1">Umidade (%)</label>
          <input
            type="number"
            value={diario.clima.umidade}
            onChange={(e) =>
              updateDiario(diario.id, {
                clima: { ...diario.clima, umidade: Number(e.target.value) },
              })
            }
            className="w-full px-3 py-2 text-sm font-mono tabular-nums border border-slate-300 rounded-md"
          />
        </div>
        <div>
          <label className="block text-xs text-slate-500 mb-1">Vento (km/h)</label>
          <input
            type="number"
            value={diario.clima.velocidadeVento}
            onChange={(e) =>
              updateDiario(diario.id, {
                clima: { ...diario.clima, velocidadeVento: Number(e.target.value) },
              })
            }
            className="w-full px-3 py-2 text-sm font-mono tabular-nums border border-slate-300 rounded-md"
          />
        </div>
        <div className="flex items-end pb-2">
          <label className="flex items-center gap-2 text-sm text-slate-700 cursor-pointer">
            <input
              type="checkbox"
              checked={diario.clima.chuva}
              onChange={(e) =>
                updateDiario(diario.id, {
                  clima: { ...diario.clima, chuva: e.target.checked },
                })
              }
              className="accent-[#004A8F]"
            />
            <span>Ocorrência de Chuva</span>
          </label>
        </div>
      </div>

      <div>
        <label className="block text-xs text-slate-500 mb-1">Observação Climática</label>
        <input
          value={diario.clima.observacao}
          onChange={(e) =>
            updateDiario(diario.id, {
              clima: { ...diario.clima, observacao: e.target.value },
            })
          }
          className="w-full px-3 py-2 text-sm border border-slate-300 rounded-md"
        />
      </div>
    </div>
  );
}
