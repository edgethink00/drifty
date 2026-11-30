import type { ChatLanguage } from "./chatCopy";

type Copy = {
  automatic: string;
  empty: string;
  unavailable: string;
  partial: string;
  closeSettings: string;
  exportSettings: string;
  viewInSettings: string;
  active: string;
  noSession: string;
  onBreak: string;
  quietHours: string;
  paused: string;
  deleteHere: string;
  deleteScope: string;
};

export const CHAT_RECOVERY_COPY: Record<ChatLanguage, Copy> = {
  en: {
    automatic: "Ask with Automatic",
    empty: "No matching records", unavailable: "Records unavailable",
    partial: "Partial records",
    closeSettings: "Open Companion & Alerts", exportSettings: "Open Privacy & Data",
    viewInSettings: "View in Settings", active: "Active now",
    noSession: "Not active now: no focus session is running", onBreak: "Not active during the session break",
    quietHours: "Not active during quiet hours", paused: "Not active while recording is paused",
    deleteHere: "Delete chat from this device", deleteScope: "Deletion applies to this device only.",
  },
  ko: {
    automatic: "자동 모델로 묻기",
    empty: "일치하는 기록 없음", unavailable: "기록 조회 불가",
    partial: "일부 기록만 확인",
    closeSettings: "동반자 및 알림 설정 열기", exportSettings: "개인정보 및 데이터 설정 열기",
    viewInSettings: "설정에서 보기", active: "지금 적용 중이에요",
    noSession: "집중 세션이 없어 지금은 적용되지 않아요", onBreak: "세션 휴식 중이라 지금은 적용되지 않아요",
    quietHours: "조용한 시간이라 지금은 적용되지 않아요", paused: "기록이 일시 정지되어 지금은 적용되지 않아요",
    deleteHere: "이 기기에서 대화 삭제", deleteScope: "삭제는 이 기기에만 적용돼요.",
  },
  es: {
    automatic: "Preguntar con Automático",
    empty: "Sin registros coincidentes", unavailable: "Registros no disponibles",
    partial: "Registros parciales",
    closeSettings: "Abrir Compañero y alertas", exportSettings: "Abrir Privacidad y datos",
    viewInSettings: "Ver en Ajustes", active: "Activo ahora",
    noSession: "Inactivo ahora: no hay una sesión de enfoque", onBreak: "Inactivo durante el descanso",
    quietHours: "Inactivo durante las horas de silencio", paused: "Inactivo mientras el registro está en pausa",
    deleteHere: "Eliminar el chat de este dispositivo", deleteScope: "Se elimina solo de este dispositivo.",
  },
  ja: {
    automatic: "自動モデルで質問",
    empty: "該当する記録なし", unavailable: "記録を読み取れません",
    partial: "一部の記録を確認",
    closeSettings: "コンパニオンと通知の設定を開く", exportSettings: "プライバシーとデータの設定を開く",
    viewInSettings: "設定で見る", active: "現在有効です",
    noSession: "集中セッションがないため、今は動作しません", onBreak: "休憩中のため、今は動作しません",
    quietHours: "おやすみ時間のため、今は動作しません", paused: "記録の一時停止中は動作しません",
    deleteHere: "このデバイスからチャットを削除", deleteScope: "削除はこのデバイスにのみ適用されます。",
  },
  "pt-BR": {
    automatic: "Perguntar com Automático",
    empty: "Nenhum registro correspondente", unavailable: "Registros indisponíveis",
    partial: "Registros parciais",
    closeSettings: "Abrir Companheiro e alertas", exportSettings: "Abrir Privacidade e dados",
    viewInSettings: "Ver nos Ajustes", active: "Ativo agora",
    noSession: "Inativo agora: nenhuma sessão de foco em andamento", onBreak: "Inativo durante a pausa",
    quietHours: "Inativo durante o horário silencioso", paused: "Inativo enquanto o registro está pausado",
    deleteHere: "Excluir conversa deste dispositivo", deleteScope: "A exclusão vale só neste dispositivo.",
  },
  "zh-Hans": {
    automatic: "使用自动模型提问",
    empty: "没有匹配的记录", unavailable: "无法读取记录", partial: "仅查看了部分记录",
    closeSettings: "打开伙伴与提醒设置", exportSettings: "打开隐私与数据设置",
    viewInSettings: "在设置中查看", active: "当前生效",
    noSession: "没有专注时段，当前不生效", onBreak: "休息期间不生效",
    quietHours: "安静时间内不生效", paused: "记录暂停期间不生效",
    deleteHere: "从此设备删除对话", deleteScope: "删除仅适用于此设备。",
  },
  fr: {
    automatic: "Demander avec le modèle automatique",
    empty: "Aucun relevé correspondant", unavailable: "Relevés indisponibles",
    partial: "Relevés partiels",
    closeSettings: "Ouvrir Compagnon et alertes", exportSettings: "Ouvrir Confidentialité et données",
    viewInSettings: "Voir dans les réglages", active: "Actif maintenant",
    noSession: "Inactif : aucune séance de concentration en cours", onBreak: "Inactif pendant la pause",
    quietHours: "Inactif pendant les heures calmes", paused: "Inactif tant que l’enregistrement est en pause",
    deleteHere: "Supprimer de cet appareil", deleteScope: "La suppression s’applique à cet appareil uniquement.",
  },
  de: {
    automatic: "Mit automatischer Modellwahl fragen",
    empty: "Keine passenden Daten", unavailable: "Aktivitätsdaten nicht verfügbar",
    partial: "Teilweise geprüfte Daten",
    closeSettings: "Begleiter und Hinweise öffnen", exportSettings: "Datenschutz und Daten öffnen",
    viewInSettings: "In den Einstellungen ansehen", active: "Gerade aktiv",
    noSession: "Gerade inaktiv: keine Fokussitzung läuft", onBreak: "In der Pause inaktiv",
    quietHours: "In den Ruhezeiten inaktiv", paused: "Inaktiv, solange die Aufzeichnung pausiert",
    deleteHere: "Chat von diesem Gerät löschen", deleteScope: "Das Löschen gilt nur auf diesem Gerät.",
  },
};
