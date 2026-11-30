import { CalendarDays, CheckCircle2, Lock, Clock } from "lucide-react";
import {
  dataPrevistaLicao,
  estadoDaLicao,
  formatarDataBR,
  type BatismoLicao,
  type BatismoTentativa,
} from "@/lib/batismo";

interface CronogramaCursoProps {
  licoes: BatismoLicao[];
  iniciadoEm: Date;
  tentativas?: BatismoTentativa[];
  /** Mostra a prova final como última etapa do cronograma. */
  mostrarProvaFinal?: boolean;
}

/**
 * Cronograma do curso: cada lição libera às 6h do dia seguinte à
 * conclusão da anterior. A data da próxima lição é real; as demais
 * são previsão no ritmo de 1 lição por dia.
 */
const CronogramaCurso = ({
  licoes,
  iniciadoEm,
  tentativas = [],
  mostrarProvaFinal = true,
}: CronogramaCursoProps) => {
  const totalDias = licoes.length > 0 ? licoes.length : 6;
  const ultima = licoes[licoes.length - 1];
  const dataProva = ultima ? dataPrevistaLicao(ultima, licoes, tentativas, iniciadoEm) : iniciadoEm;

  return (
    <div className="bg-[hsl(var(--dark-card))] rounded-2xl p-4">
      <div className="flex items-center gap-2 mb-1">
        <CalendarDays className="w-4 h-4 text-primary" />
        <span className="text-sm font-semibold">Cronograma do curso</span>
      </div>
      <p className="text-xs text-[hsl(var(--dark-muted))] mb-3">
        {totalDias} lições · 1 por dia · conclusão prevista para {formatarDataBR(dataProva)}
      </p>
      <div className="space-y-2">
        {licoes.map((licao) => {
          const data = dataPrevistaLicao(licao, licoes, tentativas, iniciadoEm);
          const estado = estadoDaLicao(licao, licoes, tentativas);
          return (
            <div
              key={licao.id}
              className="flex items-center gap-3 rounded-xl bg-[hsl(var(--dark-bg))] px-3 py-2.5"
            >
              {estado === "concluida" ? (
                <CheckCircle2 className="w-4 h-4 text-green-400 shrink-0" />
              ) : estado === "liberada" ? (
                <Clock className="w-4 h-4 text-primary shrink-0" />
              ) : (
                <Lock className="w-4 h-4 text-[hsl(var(--dark-muted))] shrink-0" />
              )}
              <div className="flex-1 min-w-0">
                <p className="text-sm font-medium truncate">
                  Lição {licao.ordem} — {licao.titulo}
                </p>
                <p className="text-[11px] text-[hsl(var(--dark-muted))]">
                  {estado === "concluida"
                    ? "Concluída"
                    : estado === "liberada"
                      ? "Liberada"
                      : estado === "aguardando_data"
                        ? `Libera em ${formatarDataBR(data)} às 6h`
                        : "Após concluir a anterior"}
                </p>
              </div>
              <span className="text-[11px] font-semibold text-[hsl(var(--dark-muted))] shrink-0">
                {formatarDataBR(data)}
              </span>
            </div>
          );
        })}
        {mostrarProvaFinal && (
          <div className="flex items-center gap-3 rounded-xl bg-primary/10 border border-primary/20 px-3 py-2.5">
            <CalendarDays className="w-4 h-4 text-primary shrink-0" />
            <div className="flex-1 min-w-0">
              <p className="text-sm font-medium">Prova final</p>
              <p className="text-[11px] text-[hsl(var(--dark-muted))]">
                Após concluir as {totalDias} lições
              </p>
            </div>
            <span className="text-[11px] font-semibold text-primary shrink-0">
              {formatarDataBR(dataProva)}
            </span>
          </div>
        )}
      </div>
    </div>
  );
};

export default CronogramaCurso;
