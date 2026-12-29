// Content, all rights reserved. See NOTICE.

// The own sections of the privacy page of Inbox Agent, and what the browser stores for the app and
// the documentation beyond the shared text of the library. They describe the code as it is: a change
// of what the service stores, sends or deletes changes this text in both languages. The German text
// is the binding one.

export interface PrivacySection {
  id: string
  title: string
  paragraphs: readonly string[]
}

export const privacySections: Record<'de-DE' | 'en-US', readonly PrivacySection[]> = {
  'de-DE': [
    {
      id: 'scope',
      title: 'Geltungsbereich',
      paragraphs: [
        'Diese Datenschutzerklärung gilt für die Startseite, die App und die Dokumentation von {product}. In der App liest, ordnet und beantwortet eine angemeldete Person die Mails ihrer eigenen Postfächer. Anmelden können sich nur die E-Mail-Adressen, die der Betreiber eingetragen hat.',
      ],
    },
    {
      id: 'account',
      title: 'Konto und Anmeldung',
      paragraphs: [
        'Bei der ersten Anmeldung nutzen Sie einen Anmeldedienst nach dem Standard OpenID Connect. Ihr Browser leitet Sie dorthin weiter, und der Dienst erfährt, dass Sie sich bei {product} anmelden. Zu Ihrem Konto speichern wir die Adresse des Dienstes, die Kennung, unter der er Sie führt, die E-Mail-Adresse, die er uns nennt, Ihre Sprache und Ihre Zeitzone sowie den Zeitpunkt, zu dem das Konto angelegt und zuletzt geändert wurde. Einen Anzeigenamen und ein Profilbild speichern wir nur, wenn Sie sie angeben oder wenn Ihr Name schon aus einer früheren Version der App im Konto steht. Das Bild rechnen wir in ein neues JPEG ohne Metadaten um. Beides können Sie jederzeit ändern oder löschen.',
        'Weitere Wege zur Anmeldung richten Sie selbst ein. Dann speichern wir Ihr Passwort als Hash, zu einem Passkey seine Kennung, seinen öffentlichen Schlüssel und die technischen Angaben Ihres Geräts dazu, zu einer Authentifikator-App deren Geheimnis verschlüsselt und die Ersatzcodes als Hash. Zu einem API-Schlüssel speichern wir seinen Namen, seine Berechtigung, einen Hash und die Zeitpunkte, zu denen er erstellt, zuletzt benutzt und widerrufen wurde. Diese Angaben zu API-Schlüsseln bleiben bis zum Löschen des Kontos gespeichert.',
        'Für jede Anmeldung speichern wir eine Sitzung. Ihr Schlüssel steht bei uns nur als Hash, also als Prüfwert, der den Schlüssel nicht enthält. Die Sitzung endet, wenn Sie sich abmelden, und in der Voreinstellung nach 7 Tagen. Abgelaufene Sitzungen löscht der Server in der Regel innerhalb von 10 Minuten. Nach falschen Codes bleibt der Eintrag, bis die Sperre für weitere Versuche abgelaufen ist. Für eine begonnene Anmeldung oder Bestätigung speichern wir Prüfwerte und, sobald der Anmeldedienst geantwortet hat, Ihre Kennung und E-Mail-Adresse von dort. Sie gilt 5 bis 15 Minuten und wird danach bei einer späteren Anmeldung gelöscht.',
        'Wir verarbeiten diese Daten, um Ihnen das Konto bereitzustellen und es vor fremdem Zugriff zu schützen. Grundlage ist Art. 6 Abs. 1 lit. b DSGVO. In den Einstellungen der App können Sie die Daten Ihres Kontos als Datei herunterladen. Postfächer und Mails sind darin nicht enthalten. Bei eingerichteter Mailzustellung sendet der Betreiber über seinen SMTP-Dienst zuerst bei Bedarf einen Link zur Bestätigung Ihrer Adresse, auch bei OpenID. Nach erneuter Anmeldung erhalten Sie einen gesonderten Löschlink. Erst Ihre Bestätigung auf der verlinkten Seite sperrt das Konto. Bis dahin können Sie die Anfrage zurückziehen. Ohne Mailzustellung genügt die erneute Anmeldung zur Löschung. Wir entfernen Ihre Daten und versuchen es bei Fehlern erneut. Bei Mailzustellung senden wir danach eine Abschlussmeldung. Die zufällige Kontonummer und Zeitpunkte der Löschung bleiben zur Verarbeitung erhalten. Mails, Ordner, Entwürfe und das Konto beim Anmeldedienst bleiben bei den Anbietern.',
      ],
    },
    {
      id: 'mailboxes',
      title: 'Verbundene Postfächer',
      paragraphs: [
        'Wenn Sie ein Postfach verbinden, speichern wir seinen Namen, den Server mit Port und Art der Verschlüsselung, Ihren Benutzernamen, Ihr Passwort verschlüsselt, die Namen der Ordner, die Sie wählen, und die Absenderadresse für Entwürfe, dazu den Stand des letzten Abrufs. Die Daten bleiben gespeichert, bis Sie das Postfach entfernen oder Ihr Konto löschen. Grundlage ist Art. 6 Abs. 1 lit. b DSGVO.',
      ],
    },
    {
      id: 'mails',
      title: 'Was zu Ihren Mails gespeichert wird',
      paragraphs: [
        'Je Mail speichern wir Name und Adresse des Absenders, bis zu 20 Empfänger (An und Cc), Betreff, Zeitpunkt, ob die Mail gelesen ist, die Kennung einer Mailingliste, bei Mails von GitHub den Grund und die Art, einen Hash zum Wiedererkennen der Mail, Kategorie und Zusammenfassung sowie die Vorschläge und was mit ihnen geschehen ist. Diese Einträge löscht der Server 90 Tage, nachdem er sie angelegt hat.',
        'Den Text und die Anhänge einer Mail speichern wir nicht. Wenn Sie eine Mail öffnen, liest der Server den Text von Ihrem Mailserver und behält ihn nicht. Die Notiz für eine Antwort und den Text der Antwort speichern wir nicht. Ein Entwurf, den Sie speichern, liegt in Ihrem Postfach.',
        'Wenn Sie den Posteingang aufräumen, speichern wir je Mail ihre Nummer im Postfach, Name und Adresse des Absenders, den Zeitpunkt des Eingangs, ob sie gelesen ist und ob sie sich abbestellen lässt, aber keinen Betreff. Diese Einträge bleiben bis zum nächsten abgeschlossenen Durchlauf, höchstens 90 Tage. Zu einer Aufräumaktion speichern wir Art, Ordner, Absender, Datum und Anzahl, solange sie läuft auch die Nummern der Mails, 90 Tage lang und ohne Ihre Bestätigung 1 Tag lang.',
        'Regeln, die Sie anlegen, speichern wir mit den Adressen und dem Text im Betreff, die Sie eingeben, bis Sie sie löschen. Wenn Sie eine Regel auf den Posteingang anwenden, speichern wir Art, Ordner und Anzahl und je Mail ihre Nummer, einen Hash und ob sie ungelesen war, damit Sie die Änderung zurücknehmen können, 90 Tage lang und ohne Ihre Bestätigung 1 Tag lang. Einen Vorschlag für eine Regel, den Sie ablehnen, speichern wir als Hash, bis Sie das Postfach entfernen. Grundlage ist Art. 6 Abs. 1 lit. b DSGVO.',
      ],
    },
    {
      id: 'third-parties',
      title: 'Daten anderer Personen in Ihren Mails',
      paragraphs: [
        'Mails enthalten Daten von Absendern und weiteren Empfängern, die kein Konto bei uns haben. Von ihnen speichern wir Name und Adresse, den Betreff und was die Zusammenfassung aus dem Text wiedergibt. Es gelten die Fristen aus dem Abschnitt „Was zu Ihren Mails gespeichert wird“: Angaben je Mail 90 Tage, Adressen in Regeln, bis die Regel gelöscht wird.',
        'Grundlage ist Art. 6 Abs. 1 lit. f DSGVO. Das berechtigte Interesse ist, dass eine Person die Mails, die sie erhalten hat, lesen, ordnen und beantworten kann.',
      ],
    },
    {
      id: 'model',
      title: 'Sprachmodell',
      paragraphs: [
        'Ohne eingeschaltetes Modell gehen keine E-Mails an einen Modellanbieter. Sie wählen den Empfänger in den Einstellungen und schalten die Verarbeitung ein. Beim gemeinsamen Modell erhält der vom Betreiber genannte Anbieter die Daten. Beim eigenen Modell verarbeitet der von Ihnen eingetragene Anbieter die Daten nach Ihrem eigenen Vertrag, gegebenenfalls im Ausland. Ein ausdrücklich angeforderter Test sendet nur erfundene Daten. Für eine Zusammenfassung erhält der Anbieter Absender, Betreff, Datum, die ersten 6000 Bytes des Textes und die Namen der Ordner, die Sie für Vorschläge zugelassen haben. Für eine Antwort, die Sie anfordern, erhält der Anbieter Absender, Betreff, Datum, die ersten 5000 Bytes des Textes und Ihre Notiz. Was das Modell antwortet, ist immer nur ein Vorschlag. Grundlage ist Art. 6 Abs. 1 lit. b DSGVO, für die Daten anderer Personen Art. 6 Abs. 1 lit. f DSGVO.',
      ],
    },
    {
      id: 'notifications',
      title: 'Benachrichtigungen',
      paragraphs: [
        'Nur wenn Sie Benachrichtigungen in einem Browser einschalten, speichern wir dessen Adresse beim Push-Dienst, zwei Schlüssel, einen Gerätenamen wie „Firefox, Linux“ und den Zeitpunkt. Die Einträge bleiben, bis Sie die Benachrichtigungen ausschalten, den Browser entfernen, sich in ihm abmelden oder Ihr Konto löschen, oder bis der Push-Dienst ihn als beendet meldet.',
        'Wenn eine Regel Sie über eine neue Mail benachrichtigen soll, gehen Absender und Betreff verschlüsselt an den Push-Dienst des Browserherstellers, etwa Google, Mozilla oder Apple. Der Dienst kann sie nicht lesen. Er sieht, dass Ihr Browser eine Nachricht erhält, wann und wie groß sie ist, und hält eine nicht zugestellte Nachricht höchstens 1 Tag. Grundlage ist Art. 6 Abs. 1 lit. b DSGVO.',
      ],
    },
    {
      id: 'backups-and-logs',
      title: 'Sicherungskopien, Protokolle und IP-Adresse',
      paragraphs: [
        'Sicherungskopien der Datenbank enthalten gelöschte Daten noch, bis die Kopien ablaufen. Die Protokolle der App enthalten keine E-Mail-Adresse, keinen Betreff, keinen Mailtext, keine Zusammenfassung und keinen Ordnernamen.',
        'Um Anmeldungen zu begrenzen, zählt der Server die Aufrufe je IP-Adresse. Die Adresse steht dafür nur im Arbeitsspeicher und nicht in der Datenbank. Grundlage ist unser berechtigtes Interesse am Schutz vor Missbrauch nach Art. 6 Abs. 1 lit. f DSGVO.',
      ],
    },
    {
      id: 'cookies',
      title: 'Cookies',
      paragraphs: [
        'Die Startseite setzt keine Cookies. Die App setzt diese Cookies: „__Host-inbox_agent_session“ hält Sie angemeldet, gilt in der Voreinstellung 7 Tage und wird beim Abmelden gelöscht. „__Host-inbox_agent_csrf“ gilt ebenso lange und beweist, dass eine Änderung von der App selbst kommt. „__Host-inbox_agent_oidc“ gilt 5 Minuten und merkt sich, zu welcher Anfrage die Antwort des Anmeldedienstes gehört. „__Host-inbox_agent_passkey“ gilt 5 Minuten und gehört zur Anmeldung mit einem Passkey. „sidebar_state“ merkt sich, ob die Seitenleiste offen ist. Die App setzt es nur, wenn Sie die Seitenleiste auf einem breiten Bildschirm ein- oder ausklappen, und es gilt 7 Tage.',
        'Die Dokumentation setzt schon beim ersten Aufruf „duxt_locale“ mit der Sprache der Seite. Wenn Sie in der API-Referenz eine Auswahl treffen, setzt sie „duxt-request-sample“ für die Programmiersprache der Beispiele und „duxt-request-body-view“ für die Ansicht der Eingabe. Diese drei Cookies gelten 1 Jahr.',
        'Die Cookies sind für die Funktionen nötig, die Sie aufrufen (§ 25 Abs. 2 Nr. 2 TDDDG). Sie können sie in den Einstellungen Ihres Browsers löschen.',
      ],
    },
  ],
  'en-US': [
    {
      id: 'scope',
      title: 'Scope',
      paragraphs: [
        'This privacy policy applies to the start page, the app and the documentation of {product}. In the app, a signed-in person reads, sorts and answers the mail of their own mailboxes. Only the email addresses that the operator has listed can sign in.',
      ],
    },
    {
      id: 'account',
      title: 'Account and sign-in',
      paragraphs: [
        'For the first sign-in you use a sign-in service that follows the OpenID Connect standard. Your browser takes you there, and the service learns that you sign in to {product}. For your account we store the address of the service, the identifier under which it knows you, the email address it gives us, your language and your time zone, and the time at which the account was created and last changed. We store a display name and a profile picture only if you enter them, or if your name is in the account from an earlier version of the app. We convert the picture to a new JPEG without metadata. You can change or remove both at any time.',
        'You set up further ways to sign in yourself. We then store your password as a hash, for a passkey its identifier, its public key and the technical details your device gives with it, and for an authenticator app its secret in encrypted form and the recovery codes as hashes. For an API key we store its name, its scope, a hash and the times at which it was created, last used and revoked. These details of API keys stay stored until you delete the account.',
        'For each sign-in we store a session. We hold its key only as a hash, a check value that does not contain the key. The session ends when you sign out, and after 7 days by default. The server normally deletes an expired session within 10 minutes. After wrong codes the entry stays until the lock against further tries has ended. For a sign-in or confirmation that has started we store check values and, once the sign-in service has answered, your identifier and email address from there. It is valid for 5 to 15 minutes and is deleted after that at a later sign-in.',
        'We process this data to provide the account to you and to protect it against access by others. The basis is Art. 6(1)(b) GDPR. In the settings of the app you can download the data of your account as a file. It does not contain mailboxes or mail. When email delivery is enabled, the operator uses its SMTP service to send an address verification link if needed, even for OpenID. After a fresh sign-in you receive a separate deletion link. Only confirming on the linked page locks the account. Until then you can withdraw the request. Without email delivery, a fresh sign-in suffices for deletion. We erase your data and retry after failures. With delivery enabled we then send a completion notice. The random account ID and deletion timestamps remain for processing. Your mail, folders, drafts and sign-in account stay with your providers.',
      ],
    },
    {
      id: 'mailboxes',
      title: 'Connected mailboxes',
      paragraphs: [
        'If you connect a mailbox, we store its name, the server with port and kind of encryption, your user name, your password in encrypted form, the names of the folders you choose and the sender address for drafts, and also the state of the last fetch. The data stays stored until you remove the mailbox or delete your account. The basis is Art. 6(1)(b) GDPR.',
      ],
    },
    {
      id: 'mails',
      title: 'What is stored about your mail',
      paragraphs: [
        'For each mail we store the name and address of the sender, up to 20 recipients (To and Cc), the subject, the time, whether the mail is read, the identifier of a mailing list, for mail from GitHub the reason and the kind, a hash to recognize the mail, the category and the summary, and the proposals and what happened to them. The server deletes these entries 90 days after it has created them.',
        'We do not store the text or the attachments of a mail. When you open a mail, the server reads the text from your mail server and does not keep it. We do not store the note for a reply or the text of the reply. A draft that you save is in your mailbox.',
        'When you clean up the inbox, we store for each mail its number in the mailbox, the name and address of the sender, the time of arrival, whether it is read and whether it can be unsubscribed, but no subject. These entries stay until the next finished run, at most 90 days. For a cleanup we store the kind, the folder, the sender, the date and the number of mails, and while it runs also the numbers of the mails, for 90 days and without your confirmation for 1 day.',
        'We store rules that you create, with the addresses and the subject text you enter, until you delete them. If you apply a rule to the inbox, we store the kind, the folder and the number of mails, and for each mail its number, a hash and whether it was unread, so that you can undo the change, for 90 days and without your confirmation for 1 day. We store a suggested rule that you refuse as a hash until you remove the mailbox. The basis is Art. 6(1)(b) GDPR.',
      ],
    },
    {
      id: 'third-parties',
      title: 'Data of other people in your mail',
      paragraphs: [
        'Mail holds data of senders and other recipients who have no account with us. Of them we store the name and address, the subject and what the summary repeats from the text. The periods of the section "What is stored about your mail" apply: the entries of a mail for 90 days, addresses in rules until the rule is deleted.',
        'The basis is Art. 6(1)(f) GDPR. The legitimate interest is that a person can read, sort and answer the mail they have received.',
      ],
    },
    {
      id: 'model',
      title: 'Language model',
      paragraphs: [
        'Without an enabled model, no mail goes to a model provider. You choose the recipient in Settings and switch processing on. The shared model sends data to the provider named by the operator. With a personal model, the provider you enter processes the data under your own contract, possibly abroad. An explicit test sends only invented data. For a summary, the provider receives the sender, the subject, the date, the first 6000 bytes of the text and the names of the folders you allowed for proposals. When you request a reply, the provider receives the sender, the subject, the date, the first 5000 bytes of the text and your note. What the model answers is always only a proposal. The basis is Art. 6(1)(b) GDPR, for the data of other people Art. 6(1)(f) GDPR.',
      ],
    },
    {
      id: 'notifications',
      title: 'Notifications',
      paragraphs: [
        'Only if you switch on notifications in a browser, we store its address at the push service, two keys, a device name such as "Firefox, Linux" and the time. The entries stay until you switch the notifications off, remove the browser, sign out in it or delete your account, or until the push service reports it as ended.',
        'If a rule is to notify you about a new mail, the sender and the subject go encrypted to the push service of the browser vendor, such as Google, Mozilla or Apple. The service cannot read them. It sees that your browser receives a message, when, and how large it is, and keeps a message that is not delivered for at most 1 day. The basis is Art. 6(1)(b) GDPR.',
      ],
    },
    {
      id: 'backups-and-logs',
      title: 'Backups, logs and IP address',
      paragraphs: [
        'Backups of the database still hold deleted data until the copies expire. The logs of the app hold no email address, no subject, no text of a mail, no summary and no folder name.',
        'To limit sign-ins, the server counts the requests per IP address. For this the address is only in the working memory and not in the database. The basis is our legitimate interest in protection against abuse under Art. 6(1)(f) GDPR.',
      ],
    },
    {
      id: 'cookies',
      title: 'Cookies',
      paragraphs: [
        'The start page sets no cookies. The app sets these cookies: "__Host-inbox_agent_session" keeps you signed in, lasts 7 days by default and is deleted when you sign out. "__Host-inbox_agent_csrf" lasts as long and proves that a change comes from the app itself. "__Host-inbox_agent_oidc" lasts 5 minutes and remembers which request the answer of the sign-in service belongs to. "__Host-inbox_agent_passkey" lasts 5 minutes and belongs to the sign-in with a passkey. "sidebar_state" remembers whether the sidebar is open. The app sets it only when you collapse or expand the sidebar on a wide screen, and it lasts 7 days.',
        'The documentation sets "duxt_locale" with the language of the page on your first visit. If you make a choice in the API reference, it sets "duxt-request-sample" for the programming language of the examples and "duxt-request-body-view" for the view of the input. These three cookies last 1 year.',
        'The cookies are necessary for the functions you call up (Section 25(2) no. 2 TDDDG). You can delete them in the settings of your browser.',
      ],
    },
  ],
}

export const browserStorage: Record<'de-DE' | 'en-US', readonly string[]> = {
  'de-DE': [
    'Die App und die Dokumentation von {product} setzen außerdem die Cookies, die im Abschnitt „Cookies“ stehen.',
    'Wenn Sie sich in der App über den Anmeldedienst anmelden, speichert Ihr Browser im Sitzungsspeicher unter „inbox-agent:return-locale“ die Sprache der Seite, damit Sie danach in derselben Sprache weiterlesen. Ihr Browser löscht den Eintrag, wenn Sie den Tab schließen.',
    'Wenn Sie in der App Benachrichtigungen einschalten, installiert Ihr Browser für die App einen Service Worker, ein Programm, das eingehende Nachrichten anzeigt und nichts zwischenspeichert, und legt ein Abonnement beim Push-Dienst an. Wenn Sie die Benachrichtigungen ausschalten, endet das Abonnement. Der Service Worker bleibt installiert, bis Sie die Daten der Website in Ihrem Browser löschen.',
    'Die Dokumentation legt eigene Einträge im lokalen Speicher an. Schon beim ersten Aufruf speichert Ihr Browser unter „nuxt-color-mode“ die Farbdarstellung, unter „duxt:recent-pages“ die Adressen und Titel der Seiten, die Sie zuletzt gelesen haben, und unter „duxt:announcements“ die Hinweise, die Sie geschlossen haben. Wenn Sie die Suche öffnen, speichert Ihr Browser den Suchindex unter Schlüsseln, die mit „content_“ beginnen. Die Suche läuft in Ihrem Browser, und Ihre Suchbegriffe werden nicht an unseren Server gesendet. Die Einträge bleiben gespeichert, bis Sie sie in den Einstellungen Ihres Browsers löschen.',
  ],
  'en-US': [
    'The app and the documentation of {product} also set the cookies named in the section "Cookies".',
    'If you sign in to the app through the sign-in service, your browser stores the language of the page in its session storage under "inbox-agent:return-locale", so that you continue in the same language afterwards. Your browser deletes the entry when you close the tab.',
    'If you switch on notifications in the app, your browser installs a service worker for the app, a program that shows incoming messages and caches nothing, and creates a subscription at the push service. If you switch the notifications off, the subscription ends. The service worker stays installed until you delete the data of the website in your browser.',
    'The documentation creates entries of its own in the local storage. From the first visit on, your browser stores the color scheme under "nuxt-color-mode", the addresses and titles of the pages you read last under "duxt:recent-pages", and the notices you have closed under "duxt:announcements". If you open the search, your browser stores the search index under keys that start with "content_". The search runs in your browser, and your search terms are not sent to our server. The entries stay stored until you delete them in the settings of your browser.',
  ],
}
