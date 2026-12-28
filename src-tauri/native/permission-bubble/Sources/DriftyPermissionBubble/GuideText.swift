// Bubble text. The first four entries of each language are AltTab's translations
// (resources/l10n); the last four are Drifty's. System Settings' own button names are
// read from macOS at run time and fill the placeholders.
enum GuideText {
    static func table(for locale: String?) -> [String: String] {
        guard let locale else { return tables["en"]! }
        let language = locale.split(separator: "-").first.map(String.init) ?? locale
        return tables[locale] ?? tables.first { $0.key.split(separator: "-").first.map(String.init) == language }?.value ?? tables["en"]!
    }

    static let tables: [String: [String: String]] = [
        "en": [
            "Click %1$@ below the app list, then choose %2$@": "Click %1$@ below the app list\nThen choose %2$@",
            "Click %1$@ in each section, then click %2$@": "Click %1$@ in each section\nThen click %2$@",
            "Select %1$@ then click %2$@": "Select %1$@ then click %2$@",
            "Close": "Close",
            "%1$@ for only the apps you pick, %2$@ for every app": "%1$@ only the apps you pick\n%2$@ every app",
            "Add apps and set each to %1$@, then click %2$@": "Add apps and set each to %1$@\nThen click %2$@",
            "%1$@ adds more apps, %2$@ removes the limit": "Click %1$@ to add more apps\nOr remove drifty with %2$@ to allow every app",
            "%1$@ if listed, otherwise %2$@": "If drifty is in the list, click %1$@\nIf not, click %2$@ and choose drifty",
        ],
        "ko": [
            "Click %1$@ below the app list, then choose %2$@": "앱 목록 아래의 %1$@ 클릭\n그런 다음 %2$@ 선택",
            "Click %1$@ in each section, then click %2$@": "각 섹션에서 %1$@ 클릭\n그런 다음 %2$@ 클릭",
            "Select %1$@ then click %2$@": "%1$@ 선택 후 %2$@ 클릭",
            "Close": "닫기",
            "%1$@ for only the apps you pick, %2$@ for every app": "%1$@ 고른 앱만 허용\n%2$@ 모든 앱 허용",
            "Add apps and set each to %1$@, then click %2$@": "앱을 추가하고 각각 %1$@ 선택\n그런 다음 %2$@ 클릭",
            "%1$@ adds more apps, %2$@ removes the limit": "%1$@ 클릭: 앱 더 추가\n모든 앱을 허용하려면 %2$@로 지운 뒤 다시 추가",
            "%1$@ if listed, otherwise %2$@": "목록에 drifty가 있으면 %1$@ 클릭\n없으면 %2$@ 클릭 후 drifty 선택",
        ],
        "ja": [
            "Click %1$@ below the app list, then choose %2$@": "アプリ一覧の下の%1$@をクリック\n次に%2$@を選択",
            "Click %1$@ in each section, then click %2$@": "各セクションで%1$@をクリック\n次に%2$@をクリック",
            "Select %1$@ then click %2$@": "%1$@を選択して%2$@をクリック",
            "Close": "閉じる",
            "%1$@ for only the apps you pick, %2$@ for every app": "%1$@ 選んだアプリのみ\n%2$@ すべてのアプリ",
            "Add apps and set each to %1$@, then click %2$@": "アプリを追加してそれぞれ%1$@を選択\n次に%2$@をクリック",
            "%1$@ adds more apps, %2$@ removes the limit": "%1$@をクリック：アプリを追加\nすべて許可するには%2$@で削除して追加し直す",
            "%1$@ if listed, otherwise %2$@": "一覧にdriftyがあれば%1$@をクリック\nなければ%2$@をクリックしてdriftyを選択",
        ],
        "es": [
            "Click %1$@ below the app list, then choose %2$@": "Haz clic en %1$@ debajo de la lista de apps\nLuego elige %2$@",
            "Click %1$@ in each section, then click %2$@": "Haz clic en %1$@ en cada sección\nLuego haz clic en %2$@",
            "Select %1$@ then click %2$@": "Selecciona %1$@ y haz clic en %2$@",
            "Close": "Cerrar",
            "%1$@ for only the apps you pick, %2$@ for every app": "%1$@ solo las apps que elijas\n%2$@ todas las apps",
            "Add apps and set each to %1$@, then click %2$@": "Añade apps y elige %1$@ en cada una\nLuego haz clic en %2$@",
            "%1$@ adds more apps, %2$@ removes the limit": "Haz clic en %1$@ para añadir más apps\nO quita drifty con %2$@ para permitir todas",
            "%1$@ if listed, otherwise %2$@": "Si drifty está en la lista, haz clic en %1$@\nSi no, haz clic en %2$@ y elige drifty",
        ],
        "fr": [
            "Click %1$@ below the app list, then choose %2$@": "Cliquez sur %1$@ sous la liste des apps\nPuis choisissez %2$@",
            "Click %1$@ in each section, then click %2$@": "Cliquez sur %1$@ dans chaque section\nPuis cliquez sur %2$@",
            "Select %1$@ then click %2$@": "Sélectionnez %1$@ puis cliquez sur %2$@",
            "Close": "Fermer",
            "%1$@ for only the apps you pick, %2$@ for every app": "%1$@ seulement les apps choisies\n%2$@ toutes les apps",
            "Add apps and set each to %1$@, then click %2$@": "Ajoutez des apps et choisissez %1$@ pour chacune\nPuis cliquez sur %2$@",
            "%1$@ adds more apps, %2$@ removes the limit": "Cliquez sur %1$@ pour ajouter des apps\nOu retirez drifty avec %2$@ pour tout autoriser",
            "%1$@ if listed, otherwise %2$@": "Si drifty est dans la liste, cliquez sur %1$@\nSinon, cliquez sur %2$@ et choisissez drifty",
        ],
        "de": [
            "Click %1$@ below the app list, then choose %2$@": "Klicke unter der App-Liste auf %1$@\nWähle dann %2$@",
            "Click %1$@ in each section, then click %2$@": "Klicke in jedem Abschnitt auf %1$@\nKlicke dann auf %2$@",
            "Select %1$@ then click %2$@": "Wähle %1$@ und klicke dann auf %2$@",
            "Close": "Schließen",
            "%1$@ for only the apps you pick, %2$@ for every app": "%1$@ nur ausgewählte Apps\n%2$@ alle Apps",
            "Add apps and set each to %1$@, then click %2$@": "Füge Apps hinzu und wähle jeweils %1$@\nKlicke dann auf %2$@",
            "%1$@ adds more apps, %2$@ removes the limit": "Klicke auf %1$@, um Apps hinzuzufügen\nOder entferne drifty mit %2$@, um alle zu erlauben",
            "%1$@ if listed, otherwise %2$@": "Wenn drifty in der Liste steht, klicke auf %1$@\nSonst klicke auf %2$@ und wähle drifty",
        ],
        "pt-BR": [
            "Click %1$@ below the app list, then choose %2$@": "Clique em %1$@ abaixo da lista de apps\nDepois escolha %2$@",
            "Click %1$@ in each section, then click %2$@": "Clique em %1$@ em cada seção\nDepois clique em %2$@",
            "Select %1$@ then click %2$@": "Selecione %1$@ e clique em %2$@",
            "Close": "Fechar",
            "%1$@ for only the apps you pick, %2$@ for every app": "%1$@ só os apps que você escolher\n%2$@ todos os apps",
            "Add apps and set each to %1$@, then click %2$@": "Adicione apps e escolha %1$@ em cada um\nDepois clique em %2$@",
            "%1$@ adds more apps, %2$@ removes the limit": "Clique em %1$@ para adicionar mais apps\nOu remova o drifty com %2$@ para permitir todos",
            "%1$@ if listed, otherwise %2$@": "Se o drifty estiver na lista, clique em %1$@\nSe não, clique em %2$@ e escolha drifty",
        ],
        "zh-Hans": [
            "Click %1$@ below the app list, then choose %2$@": "点按 App 列表下方的%1$@\n然后选取%2$@",
            "Click %1$@ in each section, then click %2$@": "在每个部分点按%1$@\n然后点按%2$@",
            "Select %1$@ then click %2$@": "选择%1$@，然后点按%2$@",
            "Close": "关闭",
            "%1$@ for only the apps you pick, %2$@ for every app": "%1$@ 仅限所选 App\n%2$@ 所有 App",
            "Add apps and set each to %1$@, then click %2$@": "添加 App 并将每个设为%1$@\n然后点按%2$@",
            "%1$@ adds more apps, %2$@ removes the limit": "点按%1$@可添加更多 App\n或用%2$@移除 drifty 后重新添加以允许所有 App",
            "%1$@ if listed, otherwise %2$@": "如果列表中有 drifty，点按%1$@\n如果没有，点按%2$@并选择 drifty",
        ],
    ]
}
