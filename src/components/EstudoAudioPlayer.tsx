import { useEffect, useRef, useState } from "react";
import { Play, Pause, Square, Loader2, BookOpen } from "lucide-react";
import { loadYouTubeApi } from "@/lib/youtubeApi";
import { toast } from "sonner";

/**
 * Player de áudio próprio da Biblioteca de Estudos.
 * Mesmo modelo de funcionamento do player dos hinos (YouTube oculto 0×0,
 * só o áudio, controles próprios), mas componente e identidade dos estudos:
 * nada de Harpa/playback aqui (pedido do Rômulo, 15/12/2026).
 */
type Props = {
  title: string;
  videoUrl?: string | null;
};

function extractYouTubeId(url: string | null | undefined): string | null {
  if (!url) return null;
  try {
    const u = new URL(url.trim());
    if (u.hostname.includes("youtu.be")) return u.pathname.slice(1) || null;
    if (u.searchParams.get("v")) return u.searchParams.get("v");
    const m = u.pathname.match(/\/(embed|shorts|v)\/([^/?#]+)/);
    if (m) return m[2];
    return null;
  } catch {
    return /^[\w-]{6,}$/.test(url) ? url : null;
  }
}

export default function EstudoAudioPlayer({ title, videoUrl }: Props) {
  const [state, setState] = useState<"idle" | "loading" | "playing" | "paused">("idle");
  const playerRef = useRef<any>(null);
  const hostRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    stop();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [videoUrl]);

  useEffect(() => {
    return () => {
      try {
        playerRef.current?.destroy?.();
      } catch {}
      playerRef.current = null;
    };
  }, []);

  async function play() {
    try {
      const videoId = extractYouTubeId(videoUrl);
      if (!videoId) {
        toast.error("Nenhum áudio cadastrado para este estudo");
        return;
      }
      setState("loading");
      const YT = await loadYouTubeApi();
      if (playerRef.current) {
        playerRef.current.playVideo();
        return;
      }
      if (!hostRef.current) return;
      const target = document.createElement("div");
      hostRef.current.appendChild(target);
      playerRef.current = new YT.Player(target, {
        height: "0",
        width: "0",
        videoId,
        playerVars: { autoplay: 1, controls: 0, playsinline: 1 },
        events: {
          onReady: (e: any) => {
            e.target.playVideo();
            setupMediaSession();
          },
          onStateChange: (e: any) => {
            const s = e.data;
            if (s === 1) setState("playing");
            else if (s === 2) setState("paused");
            else if (s === 0) setState("idle");
            else if (s === 3) setState("loading");
          },
          onError: () => {
            toast.error("Erro ao reproduzir o áudio do estudo");
            setState("idle");
          },
        },
      });
    } catch (e) {
      console.error(e);
      setState("idle");
      toast.error("Falha ao iniciar o áudio do estudo");
    }
  }

  function pause() {
    try {
      playerRef.current?.pauseVideo();
    } catch {}
  }

  function stop() {
    try {
      playerRef.current?.stopVideo?.();
      playerRef.current?.destroy?.();
    } catch {}
    playerRef.current = null;
    if (hostRef.current) hostRef.current.innerHTML = "";
    setState("idle");
    if ("mediaSession" in navigator) {
      try {
        navigator.mediaSession.metadata = null;
        navigator.mediaSession.playbackState = "none";
      } catch {}
    }
  }

  function setupMediaSession() {
    if (!("mediaSession" in navigator)) return;
    try {
      navigator.mediaSession.metadata = new MediaMetadata({
        title,
        artist: "Ministério Atalaias de Betel",
        album: "Biblioteca de Estudos",
      });
      navigator.mediaSession.setActionHandler("play", () => play());
      navigator.mediaSession.setActionHandler("pause", () => pause());
      navigator.mediaSession.setActionHandler("stop", () => stop());
    } catch {}
  }

  return (
    <div className="flex items-center gap-2 px-3 py-2 rounded-full bg-[hsl(var(--dark-card))] border border-[hsl(var(--dark-card-hover))]">
      <BookOpen className="w-3.5 h-3.5 text-primary flex-shrink-0" />
      {state === "idle" && (
        <button
          onClick={play}
          className="flex items-center gap-1.5 text-xs font-medium text-[hsl(var(--dark-text))] hover:text-primary transition"
          aria-label="Ouvir estudo"
        >
          <Play className="w-3.5 h-3.5" fill="currentColor" />
          Ouvir
        </button>
      )}
      {state === "loading" && (
        <span className="flex items-center gap-1.5 text-xs text-[hsl(var(--dark-muted))]">
          <Loader2 className="w-3.5 h-3.5 animate-spin" />
          Carregando…
        </span>
      )}
      {(state === "playing" || state === "paused") && (
        <>
          <button
            onClick={state === "playing" ? pause : play}
            className="w-6 h-6 flex items-center justify-center rounded-full bg-primary/15 text-primary hover:bg-primary/25 transition"
            aria-label={state === "playing" ? "Pausar" : "Continuar"}
          >
            {state === "playing" ? (
              <Pause className="w-3 h-3" fill="currentColor" />
            ) : (
              <Play className="w-3 h-3" fill="currentColor" />
            )}
          </button>
          <button
            onClick={stop}
            className="w-6 h-6 flex items-center justify-center rounded-full bg-[hsl(var(--destructive))]/15 text-[hsl(var(--destructive))] hover:bg-[hsl(var(--destructive))]/25 transition"
            aria-label="Parar"
          >
            <Square className="w-3 h-3" fill="currentColor" />
          </button>
          <span className="text-[10px] text-[hsl(var(--dark-muted))] truncate max-w-[140px]">
            Biblioteca de Estudos
          </span>
        </>
      )}
      <div
        ref={hostRef}
        aria-hidden="true"
        style={{ position: "absolute", width: 0, height: 0, overflow: "hidden", opacity: 0, pointerEvents: "none" }}
      />
    </div>
  );
}
