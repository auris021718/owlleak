"use client";

import { Suspense, useEffect, useRef, useState } from "react";
import { useSearchParams } from "next/navigation";
import {
  MessageCircle,
  Send,
  ImagePlus,
  ArrowLeft,
  Plus,
  X,
  Flag,
  Ban,
  ShieldAlert,
} from "lucide-react";

interface RoomItem {
  id: number;
  type: string;
  taskId: number | null;
  title: string | null;
  displayName: string;
  others: { id: number; companyName: string; specialty: string | null; region: string | null }[];
  lastMessage: { content: string | null; type: string; createdAt: string } | null;
  unread: number;
}

interface ChatMsg {
  id: number;
  type: string;
  content: string | null;
  imageUrl: string | null;
  senderPartnerId: number | null;
  senderRole: string;
  senderName: string;
  createdAt: string;
}

interface PartnerItem {
  id: number;
  companyName: string;
  contactName: string | null;
  specialty: string | null;
  region: string | null;
  rating: number;
  completedJobs: number;
  status: string;
  blockedByMe: boolean;
}

const PARTNER_STATUS_BADGE: Record<string, { label: string; className: string }> = {
  active: { label: "활성", className: "bg-emerald-500/15 text-emerald-400 border-emerald-500/30" },
  pending: { label: "검토중", className: "bg-amber-500/15 text-amber-400 border-amber-500/30" },
  inactive: { label: "비활성", className: "bg-slate-500/15 text-slate-400 border-slate-500/30" },
};

function resizeImageToDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      const max = 1280;
      const scale = Math.min(1, max / Math.max(img.width, img.height));
      const canvas = document.createElement("canvas");
      canvas.width = Math.round(img.width * scale);
      canvas.height = Math.round(img.height * scale);
      const ctx = canvas.getContext("2d");
      if (!ctx) return reject(new Error("canvas unavailable"));
      ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
      URL.revokeObjectURL(url);
      resolve(canvas.toDataURL("image/jpeg", 0.82));
    };
    img.onerror = () => reject(new Error("image load failed"));
    img.src = url;
  });
}

function ChatPageInner() {
  const searchParams = useSearchParams();
  const [myPartnerId, setMyPartnerId] = useState<number | null>(null);
  const [rooms, setRooms] = useState<RoomItem[]>([]);
  const [selectedRoomId, setSelectedRoomId] = useState<number | null>(null);
  const [roomInfo, setRoomInfo] = useState<{ type: string; title: string | null; participants: { id: number; companyName: string }[] } | null>(null);
  const [messages, setMessages] = useState<ChatMsg[]>([]);
  const [input, setInput] = useState("");
  const [sending, setSending] = useState(false);
  const [showPicker, setShowPicker] = useState(false);
  const [partners, setPartners] = useState<PartnerItem[]>([]);
  const [partnerQuery, setPartnerQuery] = useState("");
  const [errorMsg, setErrorMsg] = useState("");
  const messagesEndRef = useRef<HTMLDivElement | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const lastIdRef = useRef(0);
  const seenIdsRef = useRef<Set<number>>(new Set());
  const activeRoomRef = useRef<number | null>(null);

  // 이미 표시 중인 메시지는 id 기준으로 걸러서 추가한다 (전송 응답과 폴링이 겹쳐도 중복 표시 방지)
  const appendMessages = (incoming: ChatMsg[]) => {
    const fresh = incoming.filter((m) => !seenIdsRef.current.has(m.id));
    if (fresh.length === 0) return;
    fresh.forEach((m) => seenIdsRef.current.add(m.id));
    const last = fresh[fresh.length - 1];
    if (last && last.id > lastIdRef.current) lastIdRef.current = last.id;
    setMessages((prev) => [...prev, ...fresh]);
  };

  const selectedRoom = rooms.find((r) => r.id === selectedRoomId) || null;
  const otherPartner =
    roomInfo?.type === "dm"
      ? roomInfo.participants.find((p) => p.id !== myPartnerId) || null
      : null;
  const otherPartnerFull = otherPartner
    ? partners.find((p) => p.id === otherPartner.id) || null
    : null;

  const fetchRooms = async () => {
    try {
      const res = await fetch("/api/chat/rooms");
      const data = await res.json();
      if (data.success) setRooms(data.rooms);
    } catch {
      /* 조용히 재시도 */
    }
  };

  const fetchPartners = async () => {
    try {
      const res = await fetch("/api/chat/partners");
      const data = await res.json();
      if (data.success) setPartners(data.partners);
    } catch {
      /* 무시 */
    }
  };

  const markRead = async (roomId: number) => {
    try {
      await fetch(`/api/chat/rooms/${roomId}/read`, { method: "POST" });
      setRooms((prev) => prev.map((r) => (r.id === roomId ? { ...r, unread: 0 } : r)));
    } catch {
      /* 무시 */
    }
  };

  const loadMessages = async (roomId: number) => {
    const res = await fetch(`/api/chat/rooms/${roomId}/messages`);
    const data = await res.json();
    // 방을 이미 옮겼으면 늦게 도착한 이전 방 응답은 버린다
    if (activeRoomRef.current !== roomId) return;
    if (data.success) {
      setMessages(data.messages);
      seenIdsRef.current = new Set(data.messages.map((m: ChatMsg) => m.id));
      setRoomInfo(data.room);
      lastIdRef.current = data.messages.length
        ? data.messages[data.messages.length - 1].id
        : 0;
      markRead(roomId);
    } else if (data.error) {
      setErrorMsg(data.error);
    }
  };

  const pollNewMessages = async (roomId: number) => {
    try {
      const res = await fetch(`/api/chat/rooms/${roomId}/messages?after=${lastIdRef.current}`);
      const data = await res.json();
      if (activeRoomRef.current !== roomId) return;
      if (data.success && data.messages.length > 0) {
        appendMessages(data.messages);
        markRead(roomId);
      }
    } catch {
      /* 무시 */
    }
  };

  // 초기 로드
  useEffect(() => {
    (async () => {
      try {
        const res = await fetch("/api/auth/me");
        const data = await res.json();
        if (data.user) setMyPartnerId(data.user.partnerId);
      } catch {
        /* 무시 */
      }
      fetchRooms();
      fetchPartners();

      const taskId = searchParams.get("taskId");
      const roomParam = searchParams.get("room");
      if (taskId) {
        const r = await fetch("/api/chat/rooms", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ taskId: parseInt(taskId, 10) }),
        });
        const d = await r.json();
        if (d.success && d.roomId) {
          activeRoomRef.current = d.roomId;
          setSelectedRoomId(d.roomId);
          loadMessages(d.roomId);
        }
      } else if (roomParam) {
        const rid = parseInt(roomParam, 10);
        if (rid) {
          activeRoomRef.current = rid;
          setSelectedRoomId(rid);
          loadMessages(rid);
        }
      }
    })();
    const t = setInterval(fetchRooms, 6000);
    return () => clearInterval(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // 열린 방 폴링
  useEffect(() => {
    if (!selectedRoomId) return;
    const t = setInterval(() => pollNewMessages(selectedRoomId), 3000);
    return () => clearInterval(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selectedRoomId]);

  // 새 메시지 오면 아래로 스크롤
  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [messages]);

  const openRoom = (roomId: number) => {
    activeRoomRef.current = roomId;
    setSelectedRoomId(roomId);
    setMessages([]);
    seenIdsRef.current = new Set();
    lastIdRef.current = 0;
    setErrorMsg("");
    loadMessages(roomId);
  };

  const startDm = async (partnerId: number) => {
    const res = await fetch("/api/chat/rooms", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ partnerId }),
    });
    const data = await res.json();
    if (data.success && data.roomId) {
      setShowPicker(false);
      await fetchRooms();
      openRoom(data.roomId);
    } else {
      setErrorMsg(data.error || "대화를 시작하지 못했습니다.");
      setShowPicker(false);
    }
  };

  const sendText = async () => {
    const content = input.trim();
    if (!content || !selectedRoomId || sending) return;
    setSending(true);
    try {
      const res = await fetch(`/api/chat/rooms/${selectedRoomId}/messages`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ content }),
      });
      const data = await res.json();
      if (data.success) {
        setInput("");
        appendMessages([data.message]);
        fetchRooms();
      } else {
        setErrorMsg(data.error || "전송에 실패했습니다.");
      }
    } catch {
      setErrorMsg("전송 중 오류가 발생했습니다.");
    } finally {
      setSending(false);
    }
  };

  const sendPhoto = async (file: File) => {
    if (!selectedRoomId || sending) return;
    setSending(true);
    try {
      const dataUrl = await resizeImageToDataUrl(file);
      const res = await fetch(`/api/chat/rooms/${selectedRoomId}/messages`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ type: "image", imageUrl: dataUrl }),
      });
      const data = await res.json();
      if (data.success) {
        appendMessages([data.message]);
        fetchRooms();
      } else {
        setErrorMsg(data.error || "사진 전송에 실패했습니다.");
      }
    } catch {
      setErrorMsg("사진 처리 중 오류가 발생했습니다.");
    } finally {
      setSending(false);
    }
  };

  const reportMessage = async (messageId: number) => {
    if (!confirm("이 메시지를 신고하시겠습니까? 관리자가 확인 후 조치합니다.")) return;
    const res = await fetch("/api/chat/report", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ messageId }),
    });
    const data = await res.json();
    alert(data.message || data.error || "처리됐습니다.");
  };

  const toggleBlock = async () => {
    if (!otherPartner) return;
    const currentlyBlocked = otherPartnerFull?.blockedByMe || false;
    if (
      !currentlyBlocked &&
      !confirm(`${otherPartner.companyName}님을 차단하시겠습니까? 서로 메시지를 보낼 수 없게 됩니다.`)
    )
      return;
    const res = await fetch("/api/chat/block", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ partnerId: otherPartner.id, block: !currentlyBlocked }),
    });
    const data = await res.json();
    if (data.success) fetchPartners();
    else setErrorMsg(data.error || "차단 처리에 실패했습니다.");
  };

  const filteredPartners = partners.filter(
    (p) =>
      !partnerQuery ||
      p.companyName.includes(partnerQuery) ||
      (p.specialty || "").includes(partnerQuery) ||
      (p.region || "").includes(partnerQuery)
  );

  return (
    <div className="flex flex-1 min-h-0 w-full bg-slate-900">
      {/* 방 목록 */}
      <div
        className={`w-full md:w-80 flex-shrink-0 border-r border-slate-800 flex-col bg-slate-950/60 ${
          selectedRoomId ? "hidden md:flex" : "flex"
        }`}
      >
        <div className="flex items-center justify-between px-4 py-4 border-b border-slate-800">
          <h1 className="text-sm font-bold text-white flex items-center gap-2">
            <MessageCircle size={16} className="text-emerald-400" />
            파트너 채팅
          </h1>
          <button
            onClick={() => setShowPicker(true)}
            className="flex items-center gap-1 px-2.5 py-1.5 bg-emerald-600 hover:bg-emerald-500 text-white text-[11px] font-bold rounded-lg transition-all"
          >
            <Plus size={13} /> 새 대화
          </button>
        </div>

        <div className="flex-1 overflow-y-auto">
          {rooms.length === 0 ? (
            <div className="py-16 text-center text-slate-500 text-xs px-6">
              아직 채팅방이 없습니다.
              <br />
              작업에 배정되면 작업방이 자동으로 열리고,
              <br />새 대화로 파트너와 직접 대화할 수 있습니다.
            </div>
          ) : (
            rooms.map((room) => (
              <button
                key={room.id}
                onClick={() => openRoom(room.id)}
                className={`w-full text-left px-4 py-3 border-b border-slate-800/60 transition-all ${
                  selectedRoomId === room.id ? "bg-slate-800/70" : "hover:bg-slate-900"
                }`}
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-bold text-white truncate">
                    {room.type === "task" ? "🔧 " : ""}
                    {room.displayName}
                  </span>
                  {room.unread > 0 && (
                    <span className="flex-shrink-0 min-w-5 h-5 px-1 bg-rose-500 text-white text-[10px] font-bold rounded-full flex items-center justify-center">
                      {room.unread}
                    </span>
                  )}
                </div>
                <p className="text-[11px] text-slate-400 truncate mt-1">
                  {room.lastMessage?.content || "대화를 시작해 보세요"}
                </p>
                <p className="text-[10px] text-slate-600 mt-0.5">
                  {room.type === "task" ? "작업방" : "1:1 대화"}
                  {room.lastMessage
                    ? ` · ${new Date(room.lastMessage.createdAt).toLocaleString("ko-KR", {
                        month: "short",
                        day: "numeric",
                        hour: "2-digit",
                        minute: "2-digit",
                      })}`
                    : ""}
                </p>
              </button>
            ))
          )}
        </div>
      </div>

      {/* 대화창 */}
      <div className={`flex-1 flex-col min-w-0 ${selectedRoomId ? "flex" : "hidden md:flex"}`}>
        {!selectedRoomId ? (
          <div className="flex-1 flex items-center justify-center text-slate-500 text-xs">
            왼쪽에서 채팅방을 선택하세요
          </div>
        ) : (
          <>
            <div className="flex items-center justify-between px-4 py-3 border-b border-slate-800 bg-slate-950/60">
              <div className="flex items-center gap-2 min-w-0">
                <button
                  onClick={() => {
                    activeRoomRef.current = null;
                    setSelectedRoomId(null);
                  }}
                  className="md:hidden p-1.5 text-slate-400 hover:text-white"
                >
                  <ArrowLeft size={17} />
                </button>
                <div className="min-w-0">
                  <p className="text-sm font-bold text-white truncate">
                    {selectedRoom?.type === "task" ? "🔧 " : ""}
                    {roomInfo?.title || selectedRoom?.displayName || "대화"}
                  </p>
                  <p className="text-[10px] text-slate-500">
                    {roomInfo?.type === "task"
                      ? "작업방 · 관리자가 함께 볼 수 있습니다"
                      : "1:1 대화 · 신고된 경우에만 관리자가 확인합니다"}
                  </p>
                </div>
              </div>
              {otherPartner && (
                <button
                  onClick={toggleBlock}
                  className="flex items-center gap-1 px-2.5 py-1.5 text-[11px] font-semibold text-slate-400 hover:text-rose-300 border border-slate-700 hover:border-rose-500/40 rounded-lg transition-all"
                >
                  <Ban size={12} />
                  {otherPartnerFull?.blockedByMe ? "차단 해제" : "차단"}
                </button>
              )}
            </div>

            {errorMsg && (
              <div className="mx-4 mt-3 p-3 bg-rose-500/15 border border-rose-500/40 rounded-xl text-rose-300 text-[11px] flex items-center gap-2">
                <ShieldAlert size={14} className="flex-shrink-0" />
                {errorMsg}
                <button onClick={() => setErrorMsg("")} className="ml-auto">
                  <X size={13} />
                </button>
              </div>
            )}

            <div className="flex-1 overflow-y-auto px-4 py-4 space-y-3">
              {messages.map((m) => {
                if (m.type === "system" || m.senderRole === "system") {
                  return (
                    <div key={m.id} className="text-center">
                      <span className="inline-block px-3 py-1 bg-slate-800 text-slate-400 text-[10px] rounded-full">
                        {m.content}
                      </span>
                    </div>
                  );
                }
                const mine = m.senderPartnerId !== null && m.senderPartnerId === myPartnerId;
                return (
                  <div key={m.id} className={`flex ${mine ? "justify-end" : "justify-start"}`}>
                    <div className={`max-w-[75%] ${mine ? "items-end" : "items-start"} flex flex-col`}>
                      {!mine && (
                        <span className="text-[10px] text-slate-400 mb-1 px-1">
                          {m.senderName}
                          {m.senderRole === "admin" ? " (관리자)" : ""}
                        </span>
                      )}
                      <div
                        className={`px-3.5 py-2.5 rounded-2xl text-xs leading-relaxed ${
                          mine
                            ? "bg-emerald-600 text-white rounded-br-md"
                            : "bg-slate-800 text-slate-100 rounded-bl-md"
                        }`}
                      >
                        {m.type === "image" && m.imageUrl ? (
                          // eslint-disable-next-line @next/next/no-img-element
                          <img src={m.imageUrl} alt="현장 사진" className="max-w-56 rounded-lg" />
                        ) : (
                          <span className="whitespace-pre-wrap break-words">{m.content}</span>
                        )}
                      </div>
                      <div className="flex items-center gap-1.5 mt-1 px-1">
                        <span className="text-[9px] text-slate-600">
                          {new Date(m.createdAt).toLocaleTimeString("ko-KR", {
                            hour: "2-digit",
                            minute: "2-digit",
                          })}
                        </span>
                        {!mine && (
                          <button
                            onClick={() => reportMessage(m.id)}
                            className="text-[9px] text-slate-600 hover:text-rose-400 flex items-center gap-0.5"
                          >
                            <Flag size={9} /> 신고
                          </button>
                        )}
                      </div>
                    </div>
                  </div>
                );
              })}
              <div ref={messagesEndRef} />
            </div>

            <div className="border-t border-slate-800 px-4 py-3 bg-slate-950/60">
              <p className="text-[10px] text-slate-500 mb-2">
                고객 전화번호·주소 등 개인정보는 채팅에 올리지 마세요. 플랫폼 밖 직거래 유도는 이용
                제한 사유가 됩니다.
              </p>
              <div className="flex items-end gap-2">
                <input
                  ref={fileInputRef}
                  type="file"
                  accept="image/*"
                  className="hidden"
                  onChange={(e) => {
                    const f = e.target.files?.[0];
                    if (f) sendPhoto(f);
                    e.target.value = "";
                  }}
                />
                <button
                  onClick={() => fileInputRef.current?.click()}
                  disabled={sending}
                  className="p-2.5 text-slate-400 hover:text-white border border-slate-700 rounded-xl transition-all disabled:opacity-50"
                  title="사진 보내기"
                >
                  <ImagePlus size={17} />
                </button>
                <textarea
                  value={input}
                  onChange={(e) => setInput(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === "Enter" && !e.shiftKey) {
                      e.preventDefault();
                      sendText();
                    }
                  }}
                  rows={1}
                  placeholder="메시지를 입력하세요 (Enter 전송)"
                  className="flex-1 bg-slate-900 border border-slate-700 rounded-xl px-3.5 py-2.5 text-white text-xs resize-none focus:outline-none focus:border-emerald-500 max-h-28"
                />
                <button
                  onClick={sendText}
                  disabled={sending || !input.trim()}
                  className="p-2.5 bg-emerald-600 hover:bg-emerald-500 text-white rounded-xl transition-all disabled:opacity-40"
                  title="전송"
                >
                  <Send size={17} />
                </button>
              </div>
            </div>
          </>
        )}
      </div>

      {/* 새 대화 상대 선택 */}
      {showPicker && (
        <div className="fixed inset-0 bg-black/70 z-50 flex items-center justify-center p-4">
          <div className="bg-slate-900 border border-slate-700 rounded-3xl w-full max-w-md max-h-[80vh] flex flex-col shadow-2xl">
            <div className="flex items-center justify-between px-5 py-4 border-b border-slate-800">
              <h2 className="text-sm font-bold text-white">대화할 파트너 선택</h2>
              <button onClick={() => setShowPicker(false)} className="text-slate-400 hover:text-white">
                <X size={17} />
              </button>
            </div>
            <div className="px-5 py-3 border-b border-slate-800">
              <input
                value={partnerQuery}
                onChange={(e) => setPartnerQuery(e.target.value)}
                placeholder="상호, 분야, 지역으로 검색"
                className="w-full bg-slate-950 border border-slate-700 rounded-xl px-3.5 py-2.5 text-white text-xs focus:outline-none focus:border-emerald-500"
              />
            </div>
            <div className="flex-1 overflow-y-auto">
              {filteredPartners.length === 0 ? (
                <p className="py-12 text-center text-slate-500 text-xs">파트너가 없습니다</p>
              ) : (
                filteredPartners.map((p) => (
                  <button
                    key={p.id}
                    onClick={() => !p.blockedByMe && startDm(p.id)}
                    disabled={p.blockedByMe}
                    className="w-full text-left px-5 py-3.5 border-b border-slate-800/60 hover:bg-slate-800/50 transition-all disabled:opacity-40"
                  >
                    <div className="flex items-center justify-between">
                      <span className="flex items-center gap-1.5">
                        <span className="text-xs font-bold text-white">{p.companyName}</span>
                        {PARTNER_STATUS_BADGE[p.status] && (
                          <span
                            className={`px-1.5 py-px rounded-full border text-[9px] font-bold ${PARTNER_STATUS_BADGE[p.status].className}`}
                          >
                            {PARTNER_STATUS_BADGE[p.status].label}
                          </span>
                        )}
                      </span>
                      <span className="text-[10px] text-amber-400 font-semibold">
                        ★ {p.rating.toFixed(1)} · 완료 {p.completedJobs}건
                      </span>
                    </div>
                    <p className="text-[11px] text-slate-400 mt-0.5">
                      {[p.specialty, p.region].filter(Boolean).join(" · ") || "분야·지역 미등록"}
                      {p.blockedByMe ? " · 차단한 상대" : ""}
                    </p>
                  </button>
                ))
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

export default function PartnerChatPage() {
  return (
    <Suspense fallback={<div className="p-8 text-slate-400 text-sm">채팅을 불러오는 중입니다...</div>}>
      <ChatPageInner />
    </Suspense>
  );
}
