import type { ChatLanguage } from "./chatCopy";

type Copy = {
  automatic: string;
  empty: string;
  unavailable: string;
  partial: string;
  closeSettings: string;
  exportSettings: string;
  deleteHere: string;
  deleteScope: string;
};

export const CHAT_RECOVERY_COPY: Record<ChatLanguage, Copy> = {
  en: {
    automatic: "Ask with Automatic",
    empty: "No matching records", unavailable: "Records unavailable",
    partial: "Partial records",
    closeSettings: "Open Automatic close settings", exportSettings: "Open export dialog",
    deleteHere: "Delete chat from this device", deleteScope: "Deletion applies to this device only.",
  },
  ko: {
    automatic: "자동 모델로 묻기",
    empty: "일치하는 기록 없음", unavailable: "기록 조회 불가",
    partial: "일부 기록만 확인",
    closeSettings: "딴짓 자동 닫기 설정 열기", exportSettings: "내보내기 창 열기",
    deleteHere: "이 기기에서 대화 삭제", deleteScope: "삭제는 이 기기에만 적용돼요.",
  },
  es: {
    automatic: "Preguntar con Automático",
    empty: "Sin registros coincidentes", unavailable: "Registros no disponibles",
    partial: "Registros parciales",
    closeSettings: "Abrir ajustes de cierre automático", exportSettings: "Abrir ventana de exportación",
    deleteHere: "Eliminar el chat de este dispositivo", deleteScope: "Se elimina solo de este dispositivo.",
  },
  ja: {
    automatic: "自動モデルで質問",
    empty: "該当する記録なし", unavailable: "記録を読み取れません",
    partial: "一部の記録を確認",
    closeSettings: "自動で閉じる設定を開く", exportSettings: "エクスポート画面を開く",
    deleteHere: "このデバイスからチャットを削除", deleteScope: "削除はこのデバイスにのみ適用されます。",
  },
  "pt-BR": {
    automatic: "Perguntar com Automático",
    empty: "Nenhum registro correspondente", unavailable: "Registros indisponíveis",
    partial: "Registros parciais",
    closeSettings: "Abrir ajustes de fechamento automático", exportSettings: "Abrir janela de exportação",
    deleteHere: "Excluir conversa deste dispositivo", deleteScope: "A exclusão vale só neste dispositivo.",
  },
  "zh-Hans": {
    automatic: "使用自动模型提问",
    empty: "没有匹配的记录", unavailable: "无法读取记录", partial: "仅查看了部分记录",
    closeSettings: "打开自动关闭设置", exportSettings: "打开导出窗口",
    deleteHere: "从此设备删除对话", deleteScope: "删除仅适用于此设备。",
  },
  fr: {
    automatic: "Demander avec le modèle automatique",
    empty: "Aucun relevé correspondant", unavailable: "Relevés indisponibles",
    partial: "Relevés partiels",
    closeSettings: "Ouvrir les réglages de fermeture automatique", exportSettings: "Ouvrir la fenêtre d’exportation",
    deleteHere: "Supprimer de cet appareil", deleteScope: "La suppression s’applique à cet appareil uniquement.",
  },
  de: {
    automatic: "Mit automatischer Modellwahl fragen",
    empty: "Keine passenden Daten", unavailable: "Aktivitätsdaten nicht verfügbar",
    partial: "Teilweise geprüfte Daten",
    closeSettings: "Einstellungen zum automatischen Schließen öffnen", exportSettings: "Exportdialog öffnen",
    deleteHere: "Chat von diesem Gerät löschen", deleteScope: "Das Löschen gilt nur auf diesem Gerät.",
  },
};
