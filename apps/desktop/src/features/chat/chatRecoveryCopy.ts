import type { ChatLanguage } from "./chatCopy";

type Copy = {
  recordConnection: string;
  providerError: string;
  automatic: string;
  switchTo: string;
  narrow: string;
  creditsSpent: string;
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
    recordConnection: "Couldn't connect to your activity records. Check the connection and try again.",
    providerError: "This connection couldn't answer. Try again or choose another connection.",
    automatic: "Ask with Automatic", switchTo: "Ask with %s", narrow: "Narrow the question", creditsSpent: "Used",
    empty: "No matching records in the checked range.", unavailable: "Activity records couldn't be read.",
    partial: "Only part of the activity records could be checked.",
    closeSettings: "Open Companion & Alerts", exportSettings: "Open Privacy & Data",
    deleteHere: "Delete chat from this device", deleteScope: "Deleting here removes the chat from this device. Previously shared copies remain in Drifty’s improvement records.",
    budgetReached: "This question reached its credit limit. Try a narrower question.",
  },
  ko: {
    recordConnection: "활동 기록에 연결하지 못했어요. 연결을 확인한 뒤 다시 물어보세요.",
    providerError: "이 연결에서 답을 받지 못했어요. 다시 묻거나 다른 연결을 선택해 보세요.",
    automatic: "자동 모델로 묻기", switchTo: "%s로 다시 묻기", narrow: "질문 좁히기", creditsSpent: "사용",
    empty: "확인한 범위에 해당 기록이 없어요.", unavailable: "활동 기록을 읽지 못했어요.",
    partial: "활동 기록의 일부만 확인했어요.",
    closeSettings: "동반자 및 알림 설정 열기", exportSettings: "개인정보 및 데이터 설정 열기",
    deleteHere: "이 기기에서 대화 삭제", deleteScope: "이 목록에서 삭제하면 기기에 저장된 대화가 지워져요. 이미 공유한 사본은 Drifty 개선 기록에 남아요.",
    budgetReached: "이 질문의 크레딧 한도에 도달했어요. 범위를 좁혀 보세요.",
  },
  es: {
    recordConnection: "No se pudo conectar con tus registros de actividad. Comprueba la conexión y vuelve a preguntar.",
    providerError: "Esta conexión no pudo responder. Inténtalo de nuevo o elige otra conexión.",
    automatic: "Preguntar con Automático", switchTo: "Preguntar con %s", narrow: "Acotar la pregunta", creditsSpent: "Usado",
    empty: "No hay registros que coincidan en el intervalo consultado.", unavailable: "No se pudieron leer los registros de actividad.",
    partial: "Solo se pudo consultar una parte de los registros de actividad.",
    closeSettings: "Abrir Compañero y alertas", exportSettings: "Abrir Privacidad y datos",
    deleteHere: "Eliminar el chat de este dispositivo", deleteScope: "Al eliminarlo aquí, el chat se borra de este dispositivo. Las copias ya compartidas se conservan para mejorar Drifty.",
    budgetReached: "Esta pregunta alcanzó su límite de créditos. Prueba con una pregunta más concreta.",
  },
  ja: {
    recordConnection: "アクティビティ記録に接続できませんでした。接続を確認してからもう一度お試しください。",
    providerError: "この接続から回答を受け取れませんでした。やり直すか、別の接続を選んでください。",
    automatic: "自動モデルで質問", switchTo: "%s でもう一度質問", narrow: "質問の範囲を絞る", creditsSpent: "使用",
    empty: "確認した範囲に該当する記録はありません。", unavailable: "アクティビティ記録を読み取れませんでした。",
    partial: "アクティビティ記録の一部のみ確認できました。",
    closeSettings: "コンパニオンと通知の設定を開く", exportSettings: "プライバシーとデータの設定を開く",
    deleteHere: "このデバイスからチャットを削除", deleteScope: "ここで削除すると、このデバイスからチャットが消えます。共有済みのコピーは Drifty の改善用記録に残ります。",
    budgetReached: "この質問のクレジット上限に達しました。質問の範囲を絞ってください。",
  },
  "pt-BR": {
    recordConnection: "Não foi possível conectar aos registros de atividade. Verifique a conexão e pergunte novamente.",
    providerError: "Esta conexão não conseguiu responder. Tente novamente ou escolha outra conexão.",
    automatic: "Perguntar com Automático", switchTo: "Perguntar com %s", narrow: "Refinar a pergunta", creditsSpent: "Usado",
    empty: "Nenhum registro correspondente no período consultado.", unavailable: "Não foi possível ler os registros de atividade.",
    partial: "Foi possível consultar apenas parte dos registros de atividade.",
    closeSettings: "Abrir Companheiro e alertas", exportSettings: "Abrir Privacidade e dados",
    deleteHere: "Excluir conversa deste dispositivo", deleteScope: "Excluir aqui apaga a conversa deste dispositivo. As cópias já compartilhadas continuam nos registros de melhoria do Drifty.",
    budgetReached: "Esta pergunta atingiu o limite de créditos. Tente restringir o escopo.",
  },
  "zh-Hans": {
    recordConnection: "无法连接活动记录。请检查连接后再试。", providerError: "此连接未能回答。请重试或选择其他连接。",
    automatic: "使用自动模型提问", switchTo: "用 %s 重新提问", narrow: "缩小问题范围", creditsSpent: "已使用",
    empty: "查询范围内没有匹配的记录。", unavailable: "无法读取活动记录。", partial: "仅查阅了部分活动记录。",
    closeSettings: "打开伙伴与提醒设置", exportSettings: "打开隐私与数据设置",
    deleteHere: "从此设备删除对话", deleteScope: "在此删除只会移除此设备上的对话。已经共享的副本将保留在 Drifty 的改进记录中。",
    budgetReached: "此问题已达到额度上限。请缩小问题范围。",
  },
  fr: {
    recordConnection: "Impossible de se connecter aux relevés d’activité. Vérifiez la connexion et réessayez.",
    providerError: "Cette connexion n’a pas répondu. Réessayez ou choisissez une autre connexion.",
    automatic: "Demander avec le modèle automatique", switchTo: "Demander avec %s", narrow: "Préciser la question", creditsSpent: "Utilisé",
    empty: "Aucun relevé correspondant dans la période vérifiée.", unavailable: "Impossible de lire les relevés d’activité.",
    partial: "Seule une partie des relevés d’activité a pu être consultée.",
    closeSettings: "Ouvrir Compagnon et alertes", exportSettings: "Ouvrir Confidentialité et données",
    deleteHere: "Supprimer de cet appareil", deleteScope: "La suppression efface le chat de cet appareil. Les copies déjà partagées restent dans les dossiers d’amélioration de Drifty.",
    budgetReached: "Cette question a atteint sa limite de crédits. Essayez une question plus précise.",
  },
  de: {
    recordConnection: "Die Aktivitätsdaten konnten nicht verbunden werden. Prüfe die Verbindung und versuche es erneut.",
    providerError: "Diese Verbindung konnte nicht antworten. Versuche es erneut oder wähle eine andere Verbindung.",
    automatic: "Mit automatischer Modellwahl fragen", switchTo: "Mit %s fragen", narrow: "Frage eingrenzen", creditsSpent: "Verbraucht",
    empty: "Im geprüften Zeitraum gibt es keine passenden Daten.", unavailable: "Die Aktivitätsdaten konnten nicht gelesen werden.",
    partial: "Die Aktivitätsdaten konnten nur teilweise geprüft werden.",
    closeSettings: "Begleiter und Hinweise öffnen", exportSettings: "Datenschutz und Daten öffnen",
    deleteHere: "Chat von diesem Gerät löschen", deleteScope: "Das Löschen entfernt den Chat von diesem Gerät. Bereits geteilte Kopien bleiben in Driftys Daten zur Produktverbesserung.",
    budgetReached: "Diese Frage hat ihr Credit-Limit erreicht. Grenze die Frage weiter ein.",
  },
};
