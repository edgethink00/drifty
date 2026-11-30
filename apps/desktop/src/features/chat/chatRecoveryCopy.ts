import type { ChatLanguage } from "./chatCopy";

type Copy = {
  automatic: string;
  budgetReached: string;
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
    closeSettings: "Open Companion & Alerts", exportSettings: "Open Privacy & Data",
    deleteHere: "Delete chat from this device", deleteScope: "Deletion applies to this device only.",
    budgetReached: "This question reached its credit limit. Try a narrower question.",
  },
  ko: {
    automatic: "자동 모델로 묻기",
    empty: "일치하는 기록 없음", unavailable: "기록 조회 불가",
    partial: "일부 기록만 확인",
    closeSettings: "동반자 및 알림 설정 열기", exportSettings: "개인정보 및 데이터 설정 열기",
    deleteHere: "이 기기에서 대화 삭제", deleteScope: "삭제는 이 기기에만 적용돼요.",
    budgetReached: "이 질문의 크레딧 한도에 도달했어요. 질문을 좁혀 보세요.",
  },
  es: {
    automatic: "Preguntar con Automático",
    empty: "Sin registros coincidentes", unavailable: "Registros no disponibles",
    partial: "Registros parciales",
    closeSettings: "Abrir Compañero y alertas", exportSettings: "Abrir Privacidad y datos",
    deleteHere: "Eliminar el chat de este dispositivo", deleteScope: "Se elimina solo de este dispositivo.",
    budgetReached: "Esta pregunta alcanzó su límite de créditos. Prueba con una pregunta más concreta.",
  },
  ja: {
    automatic: "自動モデルで質問",
    empty: "該当する記録なし", unavailable: "記録を読み取れません",
    partial: "一部の記録を確認",
    closeSettings: "コンパニオンと通知の設定を開く", exportSettings: "プライバシーとデータの設定を開く",
    deleteHere: "このデバイスからチャットを削除", deleteScope: "削除はこのデバイスにのみ適用されます。",
    budgetReached: "この質問のクレジット上限に達しました。範囲を絞ってください。",
  },
  "pt-BR": {
    automatic: "Perguntar com Automático",
    empty: "Nenhum registro correspondente", unavailable: "Registros indisponíveis",
    partial: "Registros parciais",
    closeSettings: "Abrir Companheiro e alertas", exportSettings: "Abrir Privacidade e dados",
    deleteHere: "Excluir conversa deste dispositivo", deleteScope: "A exclusão vale só neste dispositivo.",
    budgetReached: "Esta pergunta atingiu o limite de créditos. Tente uma pergunta mais específica.",
  },
  "zh-Hans": {
    automatic: "使用自动模型提问",
    empty: "没有匹配的记录", unavailable: "无法读取记录", partial: "仅查看了部分记录",
    closeSettings: "打开伙伴与提醒设置", exportSettings: "打开隐私与数据设置",
    deleteHere: "从此设备删除对话", deleteScope: "删除仅适用于此设备。",
    budgetReached: "此问题已达到额度上限。请缩小问题范围。",
  },
  fr: {
    automatic: "Demander avec le modèle automatique",
    empty: "Aucun relevé correspondant", unavailable: "Relevés indisponibles",
    partial: "Relevés partiels",
    closeSettings: "Ouvrir Compagnon et alertes", exportSettings: "Ouvrir Confidentialité et données",
    deleteHere: "Supprimer de cet appareil", deleteScope: "La suppression s’applique à cet appareil uniquement.",
    budgetReached: "Cette question a atteint sa limite de crédits. Essayez une question plus précise.",
  },
  de: {
    automatic: "Mit automatischer Modellwahl fragen",
    empty: "Keine passenden Daten", unavailable: "Aktivitätsdaten nicht verfügbar",
    partial: "Teilweise geprüfte Daten",
    closeSettings: "Begleiter und Hinweise öffnen", exportSettings: "Datenschutz und Daten öffnen",
    deleteHere: "Chat von diesem Gerät löschen", deleteScope: "Das Löschen gilt nur auf diesem Gerät.",
    budgetReached: "Diese Frage hat ihr Credit-Limit erreicht. Grenze die Frage weiter ein.",
  },
};
