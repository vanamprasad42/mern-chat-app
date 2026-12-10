import { formatDuration } from "../utils/media";

export default function CallModal({
  callState,
  peerUser,
  isMuted,
  callSeconds,
  callError,
  clearCallError,
  remoteAudioRef,
  onAccept,
  onDecline,
  onEnd,
  onToggleMute,
}) {
  const showModal = callState !== "idle" && peerUser;

  return (
    <>
      {/* Hidden audio element for remote WebRTC stream */}
      <audio ref={remoteAudioRef} autoPlay playsInline className="hidden" />

      {/* Transient Call Error Toast */}
      {callError && callState === "idle" && (
        <div className="fixed top-4 right-4 z-50 flex max-w-xs items-center gap-2 rounded-xl border border-red-500/40 bg-slate-900/95 px-4 py-3 text-xs text-red-300 shadow-2xl backdrop-blur-md">
          <span className="flex-1">{callError}</span>
          <button
            type="button"
            onClick={clearCallError}
            className="cursor-pointer text-slate-400 hover:text-white"
          >
            ✕
          </button>
        </div>
      )}

      {showModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/75 px-4 backdrop-blur-sm">
          <div className="w-full max-w-xs rounded-3xl border border-slate-700/80 bg-slate-900/95 p-6 text-center shadow-2xl">
            {/* Avatar */}
            <div className="relative mx-auto mb-4 flex h-20 w-20 items-center justify-center">
              {(callState === "calling" || callState === "ringing") && (
                <span className="absolute inset-0 animate-ping rounded-full bg-indigo-500/30" />
              )}
              {peerUser.profilePic ? (
                <img
                  src={peerUser.profilePic}
                  alt={peerUser.username}
                  className="relative h-20 w-20 rounded-full border-2 border-indigo-500/60 object-cover"
                />
              ) : (
                <div className="relative flex h-20 w-20 items-center justify-center rounded-full bg-gradient-to-br from-indigo-500 to-blue-600 text-2xl font-bold text-white">
                  {peerUser.username?.slice(0, 2).toUpperCase() || "?"}
                </div>
              )}
            </div>

            <h3 className="truncate text-lg font-semibold text-white">{peerUser.username}</h3>
            <p className="mt-1 text-sm text-slate-400">
              {callState === "calling" && "Calling..."}
              {callState === "ringing" && "Incoming voice call"}
              {callState === "connected" && (
                <span className="font-medium text-emerald-400">
                  Connected · {formatDuration(callSeconds)}
                </span>
              )}
            </p>

            {callError && (
              <p className="mt-3 rounded-xl bg-red-500/15 px-3 py-2 text-xs text-red-300">
                {callError}
              </p>
            )}

            {/* Action Buttons */}
            <div className="mt-6 flex items-center justify-center gap-4">
              {callState === "ringing" ? (
                <>
                  <button
                    type="button"
                    onClick={onDecline}
                    title="Decline"
                    className="flex h-13 w-13 cursor-pointer items-center justify-center rounded-full bg-red-600 text-white shadow-lg shadow-red-600/30 transition hover:bg-red-500"
                  >
                    <svg className="h-6 w-6 rotate-[135deg]" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                      <path strokeLinecap="round" strokeLinejoin="round" d="M3 5a2 2 0 012-2h3.28a1 1 0 01.948.684l1.498 4.493a1 1 0 01-.502 1.21l-2.257 1.13a11.042 11.042 0 005.516 5.516l1.13-2.257a1 1 0 011.21-.502l4.493 1.498a1 1 0 01.684.949V19a2 2 0 01-2 2h-1C9.716 21 3 14.284 3 6V5z" />
                    </svg>
                  </button>
                  <button
                    type="button"
                    onClick={onAccept}
                    title="Accept"
                    className="flex h-13 w-13 cursor-pointer items-center justify-center rounded-full bg-emerald-600 text-white shadow-lg shadow-emerald-600/30 transition hover:bg-emerald-500"
                  >
                    <svg className="h-6 w-6" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                      <path strokeLinecap="round" strokeLinejoin="round" d="M3 5a2 2 0 012-2h3.28a1 1 0 01.948.684l1.498 4.493a1 1 0 01-.502 1.21l-2.257 1.13a11.042 11.042 0 005.516 5.516l1.13-2.257a1 1 0 011.21-.502l4.493 1.498a1 1 0 01.684.949V19a2 2 0 01-2 2h-1C9.716 21 3 14.284 3 6V5z" />
                    </svg>
                  </button>
                </>
              ) : (
                <>
                  {callState === "connected" && (
                    <button
                      type="button"
                      onClick={onToggleMute}
                      title={isMuted ? "Unmute" : "Mute"}
                      className={`flex h-12 w-12 cursor-pointer items-center justify-center rounded-full border transition ${
                        isMuted
                          ? "border-amber-500/60 bg-amber-500/20 text-amber-300"
                          : "border-slate-700 bg-slate-800 text-slate-200 hover:bg-slate-700"
                      }`}
                    >
                      {isMuted ? (
                        <svg className="h-5 w-5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                          <path strokeLinecap="round" strokeLinejoin="round" d="M5.586 15H4a1 1 0 01-1-1v-4a1 1 0 011-1h1.586l4.707-4.707C10.923 3.663 12 4.109 12 5v14c0 .891-1.077 1.337-1.707.707L5.586 15z" />
                          <path strokeLinecap="round" strokeLinejoin="round" d="M17 14l2-2m0 0l2-2m-2 2l-2-2m2 2l2 2" />
                        </svg>
                      ) : (
                        <svg className="h-5 w-5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                          <path strokeLinecap="round" strokeLinejoin="round" d="M19 11a7 7 0 01-7 7m0 0a7 7 0 01-7-7m7 7v4m0 0H8m4 0h4m-4-8a3 3 0 01-3-3V5a3 3 0 116 0v6a3 3 0 01-3 3z" />
                        </svg>
                      )}
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={onEnd}
                    title="End call"
                    className="flex h-13 w-13 cursor-pointer items-center justify-center rounded-full bg-red-600 text-white shadow-lg shadow-red-600/30 transition hover:bg-red-500"
                  >
                    <svg className="h-6 w-6 rotate-[135deg]" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                      <path strokeLinecap="round" strokeLinejoin="round" d="M3 5a2 2 0 012-2h3.28a1 1 0 01.948.684l1.498 4.493a1 1 0 01-.502 1.21l-2.257 1.13a11.042 11.042 0 005.516 5.516l1.13-2.257a1 1 0 011.21-.502l4.493 1.498a1 1 0 01.684.949V19a2 2 0 01-2 2h-1C9.716 21 3 14.284 3 6V5z" />
                    </svg>
                  </button>
                </>
              )}
            </div>
          </div>
        </div>
      )}
    </>
  );
}
