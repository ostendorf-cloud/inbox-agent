// Generated from api/openapi.yaml by `task generate:web-client`. Do not edit.

export interface paths {
    "/v1/me/model": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /**
         * Read the current model and account approval
         * @description Returns the account’s current selection and approval across sessions. A personal model takes priority.
         */
        get: operations["getModel"];
        /**
         * Save a personal model
         * @description Changing the selection clears approval. Updating only its key preserves approval.
         */
        put: operations["saveModel"];
        post?: never;
        /**
         * Clear the personal model, key and approval
         * @description Removes personal credentials and clears approval even when a shared model is available.
         */
        delete: operations["removeModel"];
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/v1/me/model/test": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /**
         * Test a selection or draft with invented data and possible charges
         * @description Uses invented mail without approving the model. The provider may charge for the request. Each instance allows ten tests per person in ten minutes, then returns 429.
         */
        post: operations["testModel"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/v1/me/model/approval": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        /**
         * Enable mail processing for the displayed selection
         * @description Approves the current model for summaries and replies. A stale selection returns 409. Review the current selection before retrying.
         */
        put: operations["approveModel"];
        post?: never;
        /**
         * Stop new mail requests
         * @description Stops new summaries and reply requests without removing saved credentials.
         */
        delete: operations["disableModel"];
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/v1/me": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /**
         * The signed-in person
         * @description Returns the person of the session with the settings.
         */
        get: operations["getMe"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        /**
         * Change the settings
         * @description Changes the language and the time zone. A field that is left out stays.
         */
        patch: operations["updateMe"];
        trace?: never;
    };
    "/v1/me/export": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /**
         * Download the account and settings
         * @description Returns what the account itself holds, for a browser session only. It has no password, key, recovery code or other secret, and nothing about mailboxes, mails, rules or activity.
         */
        get: operations["exportMe"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/v1/mailboxes": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /**
         * The connected mailboxes
         * @description A person has at most 5 mailboxes, so the list has no pages.
         */
        get: operations["listMailboxes"];
        put?: never;
        /**
         * Connect a mailbox
         * @description Signs in by IMAP and opens the inbox before anything is stored. At most 5 tries in 10 minutes for one person.
         */
        post: operations["createMailbox"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/v1/mailboxes/{mailbox_id}": {
        parameters: {
            query?: never;
            header?: never;
            path: {
                /**
                 * @description The mailbox.
                 * @example 01945c6e-7b3a-7c1e-9d2f-1a2b3c4d5e6f
                 */
                mailbox_id: components["parameters"]["MailboxID"];
            };
            cookie?: never;
        };
        /**
         * One mailbox
         * @description The password is never returned.
         */
        get: operations["getMailbox"];
        put?: never;
        post?: never;
        /**
         * Remove a mailbox
         * @description Deletes what is stored about it, with the rules and refused suggestions of this mailbox. Nothing changes in the mailbox.
         */
        delete: operations["deleteMailbox"];
        options?: never;
        head?: never;
        /**
         * Change a mailbox
         * @description A new password is tried at the server first. A field that is left out stays. An empty archive folder, drafts folder or sender address forgets the choice.
         */
        patch: operations["updateMailbox"];
        trace?: never;
    };
    "/v1/mailboxes/{mailbox_id}/sync": {
        parameters: {
            query?: never;
            header?: never;
            path: {
                /**
                 * @description The mailbox.
                 * @example 01945c6e-7b3a-7c1e-9d2f-1a2b3c4d5e6f
                 */
                mailbox_id: components["parameters"]["MailboxID"];
            };
            cookie?: never;
        };
        get?: never;
        put?: never;
        /**
         * Look for new mail now
         * @description The server does the work afterwards and reports it on the event stream.
         */
        post: operations["syncMailbox"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/v1/mailboxes/{mailbox_id}/archive-sorts": {
        parameters: {
            query?: never;
            header?: never;
            path: {
                /**
                 * @description The mailbox.
                 * @example 01945c6e-7b3a-7c1e-9d2f-1a2b3c4d5e6f
                 */
                mailbox_id: components["parameters"]["MailboxID"];
            };
            cookie?: never;
        };
        /**
         * Read the latest archive sort
         * @description Read the latest archive sort for the selected mailbox. Subfolders are never scanned.
         */
        get: operations["latestArchiveSort"];
        put?: never;
        /**
         * Scan the archive for service folders
         * @description Scan the archive for service folders for the selected mailbox. Subfolders are never scanned.
         */
        post: operations["scanArchiveSort"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/v1/mailboxes/{mailbox_id}/archive-sorts/{sort_id}/confirm": {
        parameters: {
            query?: never;
            header?: never;
            path: {
                /**
                 * @description The mailbox.
                 * @example 01945c6e-7b3a-7c1e-9d2f-1a2b3c4d5e6f
                 */
                mailbox_id: components["parameters"]["MailboxID"];
                /** @description The archive sort. */
                sort_id: string;
            };
            cookie?: never;
        };
        get?: never;
        put?: never;
        /**
         * Confirm the archive preview
         * @description Confirm the archive preview for the selected mailbox. Subfolders are never scanned.
         */
        post: operations["confirmArchiveSort"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/v1/mailboxes/{mailbox_id}/archive-sorts/{sort_id}/stop": {
        parameters: {
            query?: never;
            header?: never;
            path: {
                /**
                 * @description The mailbox.
                 * @example 01945c6e-7b3a-7c1e-9d2f-1a2b3c4d5e6f
                 */
                mailbox_id: components["parameters"]["MailboxID"];
                /** @description The archive sort. */
                sort_id: string;
            };
            cookie?: never;
        };
        get?: never;
        put?: never;
        /**
         * Stop the archive sort
         * @description Stop the archive sort for the selected mailbox. Subfolders are never scanned.
         */
        post: operations["stopArchiveSort"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/v1/mailboxes/{mailbox_id}/archive-sorts/{sort_id}/undo": {
        parameters: {
            query?: never;
            header?: never;
            path: {
                /**
                 * @description The mailbox.
                 * @example 01945c6e-7b3a-7c1e-9d2f-1a2b3c4d5e6f
                 */
                mailbox_id: components["parameters"]["MailboxID"];
                /** @description The archive sort. */
                sort_id: string;
            };
            cookie?: never;
        };
        get?: never;
        put?: never;
        /**
         * Return sorted messages to the archive
         * @description Return sorted messages to the archive for the selected mailbox. Subfolders are never scanned.
         */
        post: operations["undoArchiveSort"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/v1/mailboxes/{mailbox_id}/services/preview": {
        parameters: {
            query?: never;
            header?: never;
            path: {
                /**
                 * @description The mailbox.
                 * @example 01945c6e-7b3a-7c1e-9d2f-1a2b3c4d5e6f
                 */
                mailbox_id: components["parameters"]["MailboxID"];
            };
            cookie?: never;
        };
        get?: never;
        put?: never;
        /**
         * Preview service folders
         * @description Search observed senders and preview proposed settings without changing mail or folders.
         */
        post: operations["previewServices"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/v1/mailboxes/{mailbox_id}/services/{service_id}/regroup": {
        parameters: {
            query?: never;
            header?: never;
            path: {
                /**
                 * @description The mailbox.
                 * @example 01945c6e-7b3a-7c1e-9d2f-1a2b3c4d5e6f
                 */
                mailbox_id: components["parameters"]["MailboxID"];
                /** @description Current service of the senders. */
                service_id: string;
            };
            cookie?: never;
        };
        get?: never;
        put?: never;
        /**
         * Join or split selected senders
         * @description Choose another service to join or a new name to split. Counts follow the senders.
         */
        post: operations["regroupSenders"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/v1/mailboxes/{mailbox_id}/services/{service_id}": {
        parameters: {
            query?: never;
            header?: never;
            path: {
                /**
                 * @description The mailbox.
                 * @example 01945c6e-7b3a-7c1e-9d2f-1a2b3c4d5e6f
                 */
                mailbox_id: components["parameters"]["MailboxID"];
                /** @description The service to change. */
                service_id: string;
            };
            cookie?: never;
        };
        get?: never;
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        /**
         * Change a service
         * @description Set the name, kind and optional existing folder for future filing.
         */
        patch: operations["updateService"];
        trace?: never;
    };
    "/v1/mailboxes/{mailbox_id}/folders": {
        parameters: {
            query?: never;
            header?: never;
            path: {
                /**
                 * @description The mailbox.
                 * @example 01945c6e-7b3a-7c1e-9d2f-1a2b3c4d5e6f
                 */
                mailbox_id: components["parameters"]["MailboxID"];
            };
            cookie?: never;
        };
        /**
         * The folders of a mailbox
         * @description Read from the server at the time of the request.
         */
        get: operations["listFolders"];
        put?: never;
        /**
         * Create a folder
         * @description Creates a folder at the server and subscribes to it. A folder that exists already counts as created. No folder is renamed or deleted.
         */
        post: operations["createFolder"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/v1/mailboxes/{mailbox_id}/scan": {
        parameters: {
            query?: never;
            header?: never;
            path: {
                /**
                 * @description The mailbox.
                 * @example 01945c6e-7b3a-7c1e-9d2f-1a2b3c4d5e6f
                 */
                mailbox_id: components["parameters"]["MailboxID"];
            };
            cookie?: never;
        };
        /**
         * The scan of the inbox
         * @description The finished scan the overview shows, and a newer one that runs or failed.
         */
        get: operations["getScan"];
        put?: never;
        /**
         * Read the inbox
         * @description Reads the headers of the whole inbox afterwards and reports it on the event stream. When a scan runs, that one is returned. A failed one is deleted.
         */
        post: operations["startScan"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/v1/mailboxes/{mailbox_id}/scan/stop": {
        parameters: {
            query?: never;
            header?: never;
            path: {
                /**
                 * @description The mailbox.
                 * @example 01945c6e-7b3a-7c1e-9d2f-1a2b3c4d5e6f
                 */
                mailbox_id: components["parameters"]["MailboxID"];
            };
            cookie?: never;
        };
        get?: never;
        put?: never;
        /**
         * Stop reading the inbox
         * @description Deletes the running scan and keeps the finished one.
         */
        post: operations["stopScan"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/v1/mailboxes/{mailbox_id}/senders": {
        parameters: {
            query?: never;
            header?: never;
            path: {
                /**
                 * @description The mailbox.
                 * @example 01945c6e-7b3a-7c1e-9d2f-1a2b3c4d5e6f
                 */
                mailbox_id: components["parameters"]["MailboxID"];
            };
            cookie?: never;
        };
        /**
         * Who fills the inbox
         * @description The senders of the finished scan, the one with the most mails first. Empty before the first scan is done.
         */
        get: operations["listSenders"];
        put?: never;
        /**
         * Remember selected Done folders
         * @description Saves choices for later clicks without moving mail.
         */
        post: operations["saveSenderFolders"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/v1/senders/{sender_id}/unsubscribe": {
        parameters: {
            query?: never;
            header?: never;
            path: {
                /**
                 * @description The id of a sender of the list.
                 * @example 01945c6e-7b3a-7c1e-9d2f-1a2b3c4d5e72
                 */
                sender_id: string;
            };
            cookie?: never;
        };
        /**
         * Where to unsubscribe
         * @description Read from the newest mail of the sender that names an address, at the time of the request. Nothing is stored and nothing is sent.
         */
        get: operations["getUnsubscribe"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/v1/mailboxes/{mailbox_id}/cleanups": {
        parameters: {
            query?: never;
            header?: never;
            path: {
                /**
                 * @description The mailbox.
                 * @example 01945c6e-7b3a-7c1e-9d2f-1a2b3c4d5e6f
                 */
                mailbox_id: components["parameters"]["MailboxID"];
            };
            cookie?: never;
        };
        /**
         * The last cleanups
         * @description The newest 20, without previews.
         */
        get: operations["listCleanups"];
        put?: never;
        /**
         * Preview a cleanup
         * @description Counts the mails of the finished scan that are still in the inbox and returns their number and a sample. Nothing changes in the mailbox. It replaces an older preview of the mailbox.
         */
        post: operations["createCleanup"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/v1/cleanups/{cleanup_id}/confirm": {
        parameters: {
            query?: never;
            header?: never;
            path: {
                /**
                 * @description The cleanup.
                 * @example 01945c6e-7b3a-7c1e-9d2f-1a2b3c4d5e73
                 */
                cleanup_id: components["parameters"]["CleanupID"];
            };
            cookie?: never;
        };
        get?: never;
        put?: never;
        /**
         * Start a cleanup
         * @description Starts a preview. A cleanup in any other state is returned unchanged.
         */
        post: operations["confirmCleanup"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/v1/cleanups/{cleanup_id}/undo": {
        parameters: {
            query?: never;
            header?: never;
            path: {
                /**
                 * @description The cleanup.
                 * @example 01945c6e-7b3a-7c1e-9d2f-1a2b3c4d5e73
                 */
                cleanup_id: components["parameters"]["CleanupID"];
            };
            cookie?: never;
        };
        get?: never;
        put?: never;
        /**
         * Undo a sorted archive cleanup
         * @description Return verified messages to the inbox with their earlier read state.
         */
        post: operations["undoCleanup"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/v1/cleanups/{cleanup_id}/stop": {
        parameters: {
            query?: never;
            header?: never;
            path: {
                /**
                 * @description The cleanup.
                 * @example 01945c6e-7b3a-7c1e-9d2f-1a2b3c4d5e73
                 */
                cleanup_id: components["parameters"]["CleanupID"];
            };
            cookie?: never;
        };
        get?: never;
        put?: never;
        /**
         * Stop a cleanup
         * @description Stops a running one. What was done stays done. A cleanup in any other state is returned unchanged.
         */
        post: operations["stopCleanup"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/v1/days/{date}": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /**
         * One day
         * @description The counts of the messages that arrived on this day in the time zone of the person, the lists with their numbers and the state of each mailbox.
         */
        get: operations["getDay"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/v1/messages": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /**
         * The messages of a day
         * @description Newest first. With a category the messages of grouped lists are left out. With a list_id only the grouped messages of that list are returned.
         */
        get: operations["listMessages"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/v1/messages/{message_id}": {
        parameters: {
            query?: never;
            header?: never;
            path: {
                /**
                 * @description The message.
                 * @example 01945c6e-7b3a-7c1e-9d2f-1a2b3c4d5e70
                 */
                message_id: components["parameters"]["MessageID"];
            };
            cookie?: never;
        };
        /**
         * One message
         * @description The stored data of a message, without its text.
         */
        get: operations["getMessage"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/v1/messages/{message_id}/content": {
        parameters: {
            query?: never;
            header?: never;
            path: {
                /**
                 * @description The message.
                 * @example 01945c6e-7b3a-7c1e-9d2f-1a2b3c4d5e70
                 */
                message_id: components["parameters"]["MessageID"];
            };
            cookie?: never;
        };
        /**
         * The text of a mail
         * @description Read from the mailbox at the time of the request and returned as plain text. Nothing is stored. The answer is 409 message_gone when the mail is no longer in the inbox.
         */
        get: operations["getMessageContent"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/v1/messages/{message_id}/retry-summary": {
        parameters: {
            query?: never;
            header?: never;
            path: {
                /**
                 * @description The message.
                 * @example 01945c6e-7b3a-7c1e-9d2f-1a2b3c4d5e70
                 */
                message_id: components["parameters"]["MessageID"];
            };
            cookie?: never;
        };
        get?: never;
        put?: never;
        /**
         * Queue a failed summary again
         * @description For example, POST /v1/messages/01940a31-7058-7000-8000-000000000001/retry-summary queues one failed inbox message under the daily limits. Requires a session (401) and a trusted origin (403). An invalid ID returns 400, an unknown or foreign ID 404. Gone or stale mail, an inactive mailbox or another state (summary_not_failed) returns 409. Each person can request up to 10 retries in 10 minutes. Further requests return 429 rate_limited. Without a configured model the service returns 503 model_unavailable.
         */
        post: operations["retrySummary"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/v1/messages/{message_id}/reply-proposals": {
        parameters: {
            query?: never;
            header?: never;
            path: {
                /**
                 * @description The message.
                 * @example 01945c6e-7b3a-7c1e-9d2f-1a2b3c4d5e70
                 */
                message_id: components["parameters"]["MessageID"];
            };
            cookie?: never;
        };
        get?: never;
        put?: never;
        /**
         * Ask the model for a reply
         * @description Reads the mail from the mailbox, asks the model and returns a proposed text with the recipient and the subject that a draft would get. Nothing is stored. The answer can take up to 100 seconds, so a proxy in front of the API has to wait at least that long. At most 10 proposals in 10 minutes for one person.
         */
        post: operations["proposeReply"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/v1/messages/{message_id}/drafts": {
        parameters: {
            query?: never;
            header?: never;
            path: {
                /**
                 * @description The message.
                 * @example 01945c6e-7b3a-7c1e-9d2f-1a2b3c4d5e70
                 */
                message_id: components["parameters"]["MessageID"];
            };
            cookie?: never;
        };
        get?: never;
        put?: never;
        /**
         * Save a reply as a draft
         * @description Writes a draft with the text into the drafts folder of the mailbox. The recipient, the subject and every header are read from the mail. Nothing is sent. After 502 draft_unconfirmed the draft may or may not be in the folder.
         */
        post: operations["createDraft"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/v1/messages/{message_id}/actions": {
        parameters: {
            query?: never;
            header?: never;
            path: {
                /**
                 * @description The message.
                 * @example 01945c6e-7b3a-7c1e-9d2f-1a2b3c4d5e70
                 */
                message_id: components["parameters"]["MessageID"];
            };
            cookie?: never;
        };
        get?: never;
        put?: never;
        /**
         * An action of your own choice
         * @description The action is confirmed at once. An open proposal of the message is dismissed.
         */
        post: operations["createAction"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/v1/actions": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /**
         * The same action of your own choice for several messages
         * @description For a list of up to 100 messages, for example all of one mailing list. Every action is confirmed at once, and each message has its own result. A Done choice with remember also saves the folder for the List-Id of the mail, or for its full sender address without one. The action and the saved entry are stored together or not at all. The timing arrival needs one message with override and remember. It puts an enabled rule first, or changes the one rule that moves mail of the same sender or list, and never moves older mail. It is refused with rule_limit at 200 rules and with saved_entry_ambiguous when several such rules exist.
         */
        post: operations["createActions"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/v1/actions/confirm": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /**
         * Confirm proposals
         * @description Confirms up to 100 proposals. Each one has its own result.
         */
        post: operations["confirmActions"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/v1/actions/dismiss": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /**
         * Dismiss proposals
         * @description Dismisses up to 100 proposals. Nothing changes in the mailbox.
         */
        post: operations["dismissActions"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/v1/actions/undo": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /**
         * Undo Done or an automatic rule action
         * @description Requests undo for up to 100 completed actions. Only the latest action on each message qualifies. Undo restores unread status if the action marked the mail as read. A result of undo_requested means the work is queued. A result of not_open means there is nothing to undo.
         */
        post: operations["undoActions"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/v1/done-folders": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /**
         * The remembered folders for Done
         * @description The newest first, also those that are switched off. They only choose the folder. Mail moves when you click Done.
         */
        get: operations["listDoneFolders"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/v1/done-folders/{done_folder_id}": {
        parameters: {
            query?: never;
            header?: never;
            path: {
                /**
                 * @description The remembered folder.
                 * @example 01945c6e-7b3a-7c1e-9d2f-1a2b3c4d5e75
                 */
                done_folder_id: components["parameters"]["DoneFolderID"];
            };
            cookie?: never;
        };
        /**
         * One remembered folder
         * @description The entry with its state.
         */
        get: operations["getDoneFolder"];
        put?: never;
        post?: never;
        /**
         * Forget a remembered folder
         * @description Done uses the next matching destination again. Nothing changes in a mailbox.
         */
        delete: operations["deleteDoneFolder"];
        options?: never;
        head?: never;
        /**
         * Change or switch a remembered folder
         * @description What is left out stays. A new folder and switching on are checked at the mail server and refused with folder_unavailable, folder_not_allowed or move_not_supported. Switching off always works.
         */
        patch: operations["updateDoneFolder"];
        trace?: never;
    };
    "/v1/done-folders/{done_folder_id}/convert": {
        parameters: {
            query?: never;
            header?: never;
            path: {
                /**
                 * @description The remembered folder.
                 * @example 01945c6e-7b3a-7c1e-9d2f-1a2b3c4d5e75
                 */
                done_folder_id: components["parameters"]["DoneFolderID"];
            };
            cookie?: never;
        };
        get?: never;
        put?: never;
        /**
         * Move new mail into the remembered folder at once
         * @description Turns the entry into a move rule at the first place and deletes the entry. The rule acts without a click when the entry was switched on, otherwise it only proposes. Mail that is already in the inbox stays there. A key that is no full address or List-Id is refused with not_convertible. When one rule already moves mail of the same sender or list elsewhere, the answer is saved_entry_exists with its identity. Send that id as replaces to change it. Several such rules are refused with saved_entry_ambiguous, and 200 rules with rule_limit. Nothing changes when the request is refused.
         */
        post: operations["convertDoneFolder"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/v1/rules": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /**
         * The rules
         * @description In their order, the first that matches a mail decides. A person has at most 200 rules, so the list has no pages.
         */
        get: operations["listRules"];
        put?: never;
        /**
         * Add a rule
         * @description The rule also applies to the mail of the last 7 days that is still in the inbox and that you have not decided about. The trash is refused as the folder of a move.
         */
        post: operations["createRule"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/v1/rules/preview": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /**
         * What a rule would match
         * @description Counts the mail of the last 7 days that is still in the inbox and not decided. Send a place for a new rule, or the rule_id of the rule you change. Nothing is stored.
         */
        post: operations["previewRule"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/v1/rules/{rule_id}": {
        parameters: {
            query?: never;
            header?: never;
            path: {
                /**
                 * @description The rule.
                 * @example 01945c6e-7b3a-7c1e-9d2f-1a2b3c4d5e72
                 */
                rule_id: components["parameters"]["RuleID"];
            };
            cookie?: never;
        };
        get?: never;
        /**
         * Change a rule
         * @description Replaces the conditions, the category and the action. The place in the order stays. The trash is refused as the folder of a move. A rule that acts by itself is switched off.
         */
        put: operations["updateRule"];
        post?: never;
        /**
         * Delete a rule
         * @description Open proposals of the rule for mail of the last 7 days no longer apply. Proposals for older mail stay open. What the rule did not do yet is not done. Nothing changes in a mailbox.
         */
        delete: operations["deleteRule"];
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/v1/rules/{rule_id}/move": {
        parameters: {
            query?: never;
            header?: never;
            path: {
                /**
                 * @description The rule.
                 * @example 01945c6e-7b3a-7c1e-9d2f-1a2b3c4d5e72
                 */
                rule_id: components["parameters"]["RuleID"];
            };
            cookie?: never;
        };
        get?: never;
        put?: never;
        /**
         * Change the order
         * @description Puts the rule at a place of the list.
         */
        post: operations["moveRule"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/v1/rules/{rule_id}/convert": {
        parameters: {
            query?: never;
            header?: never;
            path: {
                /**
                 * @description The rule.
                 * @example 01945c6e-7b3a-7c1e-9d2f-1a2b3c4d5e72
                 */
                rule_id: components["parameters"]["RuleID"];
            };
            cookie?: never;
        };
        get?: never;
        put?: never;
        /**
         * Use the folder of a rule only for Done
         * @description Turns a move rule into an enabled remembered folder and deletes the rule. The rule needs one mailbox and a full sender address or a List-Id as its only condition, otherwise the answer is not_convertible. The place, the category and also_mark_read of the rule are lost. When another folder is remembered for the same sender or list, the answer is saved_entry_exists with its identity. Send that id as replaces to change it. Nothing changes when the request is refused.
         */
        post: operations["convertRule"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/v1/rules/{rule_id}/preview": {
        parameters: {
            query?: never;
            header?: never;
            path: {
                /**
                 * @description The rule.
                 * @example 01945c6e-7b3a-7c1e-9d2f-1a2b3c4d5e72
                 */
                rule_id: components["parameters"]["RuleID"];
            };
            cookie?: never;
        };
        /**
         * What a rule would have done
         * @description The mail stored in the last 7 days that this rule decides in the current order, also mail that left the inbox or was decided. Read it before you switch the rule on.
         */
        get: operations["previewRuleSwitch"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/v1/rules/{rule_id}/switch-on": {
        parameters: {
            query?: never;
            header?: never;
            path: {
                /**
                 * @description The rule.
                 * @example 01945c6e-7b3a-7c1e-9d2f-1a2b3c4d5e72
                 */
                rule_id: components["parameters"]["RuleID"];
            };
            cookie?: never;
        };
        get?: never;
        put?: never;
        /**
         * Let a rule act by itself
         * @description From now on the rule archives, moves or marks as read the mail that is stored afterwards, without a click. Refused for keep, and with folder_not_allowed when the target is marked as the trash or for junk. A move is also refused with folder_unavailable when the folder is missing and with move_not_supported when the server cannot move mail.
         */
        post: operations["switchRuleOn"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/v1/rules/{rule_id}/switch-off": {
        parameters: {
            query?: never;
            header?: never;
            path: {
                /**
                 * @description The rule.
                 * @example 01945c6e-7b3a-7c1e-9d2f-1a2b3c4d5e72
                 */
                rule_id: components["parameters"]["RuleID"];
            };
            cookie?: never;
        };
        get?: never;
        put?: never;
        /**
         * Stop a rule from acting by itself
         * @description What waits stays as a proposal, also of a held rule.
         */
        post: operations["switchRuleOff"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/v1/rules/{rule_id}/continue": {
        parameters: {
            query?: never;
            header?: never;
            path: {
                /**
                 * @description The rule.
                 * @example 01945c6e-7b3a-7c1e-9d2f-1a2b3c4d5e72
                 */
                rule_id: components["parameters"]["RuleID"];
            };
            cookie?: never;
        };
        get?: never;
        put?: never;
        /**
         * Carry out what a held rule waits with
         * @description Carries out all mail that waits and ends the hold. A rule that is not held is returned unchanged.
         */
        post: operations["continueRule"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/v1/rules/{rule_id}/runs": {
        parameters: {
            query?: never;
            header?: never;
            path: {
                /**
                 * @description The rule.
                 * @example 01945c6e-7b3a-7c1e-9d2f-1a2b3c4d5e72
                 */
                rule_id: components["parameters"]["RuleID"];
            };
            cookie?: never;
        };
        get?: never;
        put?: never;
        /**
         * Count what a rule would do to an inbox
         * @description Counts the mails of the whole inbox that this rule decides first and that you have not decided about, for mark_read only unread ones. The server counts afterwards and reports it on the event stream. Nothing changes before you confirm. It replaces a count of the mailbox that is not confirmed.
         */
        post: operations["createRuleRun"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/v1/rule-runs": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /**
         * The last runs
         * @description The newest 20, with those that count or wait for their click.
         */
        get: operations["listRuleRuns"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/v1/rule-runs/{run_id}/sample": {
        parameters: {
            query?: never;
            header?: never;
            path: {
                /**
                 * @description The run of a rule.
                 * @example 01945c6e-7b3a-7c1e-9d2f-1a2b3c4d5e74
                 */
                run_id: components["parameters"]["RunID"];
            };
            cookie?: never;
        };
        /**
         * Some of the counted mails
         * @description Up to ten of the newest, read from the server at the time of the request and not stored.
         */
        get: operations["getRuleRunSample"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/v1/rule-runs/{run_id}/confirm": {
        parameters: {
            query?: never;
            header?: never;
            path: {
                /**
                 * @description The run of a rule.
                 * @example 01945c6e-7b3a-7c1e-9d2f-1a2b3c4d5e74
                 */
                run_id: components["parameters"]["RunID"];
            };
            cookie?: never;
        };
        get?: never;
        put?: never;
        /**
         * Carry out a run
         * @description Acts on exactly the counted mails. A run in any other state than preview is returned unchanged.
         */
        post: operations["confirmRuleRun"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/v1/rule-runs/{run_id}/stop": {
        parameters: {
            query?: never;
            header?: never;
            path: {
                /**
                 * @description The run of a rule.
                 * @example 01945c6e-7b3a-7c1e-9d2f-1a2b3c4d5e74
                 */
                run_id: components["parameters"]["RunID"];
            };
            cookie?: never;
        };
        get?: never;
        put?: never;
        /**
         * Stop a run
         * @description Stops a running one, what was done stays done. A run that counts or waits for its click is deleted. A run in any other state is returned unchanged.
         */
        post: operations["stopRuleRun"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/v1/rule-runs/{run_id}/undo": {
        parameters: {
            query?: never;
            header?: never;
            path: {
                /**
                 * @description The run of a rule.
                 * @example 01945c6e-7b3a-7c1e-9d2f-1a2b3c4d5e74
                 */
                run_id: components["parameters"]["RunID"];
            };
            cookie?: never;
        };
        get?: never;
        put?: never;
        /**
         * Undo a run
         * @description Puts all mails of an ended run back into the inbox, unread again when the run made them read. A run that cannot be undone is returned unchanged. run_open means that the mailbox still works on a run: try again in a moment.
         */
        post: operations["undoRuleRun"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/v1/rule-suggestions": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /**
         * Suggested rules
         * @description Worked out from your decisions when they are read. When the 5 latest decisions about similar mail are equal, a rule is suggested. At most 20, so the list has no pages.
         */
        get: operations["listRuleSuggestions"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/v1/rule-suggestions/{suggestion_id}/dismiss": {
        parameters: {
            query?: never;
            header?: never;
            path: {
                /**
                 * @description The id of the suggestion.
                 * @example 9f86d081884c7d659a2feaa0c55ad015a3bf4f1b2b0b822cd15d6c15b0f00a08
                 */
                suggestion_id: string;
            };
            cookie?: never;
        };
        get?: never;
        put?: never;
        /**
         * Do not suggest a rule again
         * @description Stores a hash of the conditions and the action.
         */
        post: operations["dismissRuleSuggestion"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/v1/push-subscriptions": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /**
         * The browsers that get notifications
         * @description A person has at most 10, so the list has no pages. The address at the push service and the keys are never returned.
         */
        get: operations["listPushSubscriptions"];
        put?: never;
        /**
         * Notify a browser
         * @description Stores the push subscription of a browser. The same endpoint of the same person again replaces the keys and the label and keeps the id. Answers push_off when the server has no key and push_subscription_limit for an 11th browser.
         */
        post: operations["createPushSubscription"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/v1/push-subscriptions/{subscription_id}": {
        parameters: {
            query?: never;
            header?: never;
            path: {
                /**
                 * @description The id of the entry.
                 * @example 01945c6e-7b3a-7c1e-9d2f-1a2b3c4d5e73
                 */
                subscription_id: string;
            };
            cookie?: never;
        };
        get?: never;
        put?: never;
        post?: never;
        /**
         * Stop notifying a browser
         * @description Deletes the entry. The browser gets no notification any more.
         */
        delete: operations["deletePushSubscription"];
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/v1/events": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /**
         * What changed
         * @description Server-sent events named messages, mailboxes and cleanup, without data. Read the resource again when one arrives. cleanup stands for the scans, the cleanups and the runs of rules.
         */
        get: operations["streamEvents"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
}
export type webhooks = Record<string, never>;
export interface components {
    schemas: {
        /** @description Personal HTTPS model. Supply a key or set retain to reuse the stored key. */
        ModelEntry: {
            /**
             * @example openai
             * @enum {string}
             */
            protocol: "openai" | "claude";
            /** @example https://model.example.com/v1 */
            endpoint: string;
            /** @example sample */
            name: string;
            /** @example true */
            retain: boolean;
            /** @example example-only */
            key?: string;
        };
        /** @description Approval for the displayed selection. */
        ModelApproval: {
            /** @example 0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef */
            selection: string;
        };
        /** @description An unsaved entry or the ID of the current model. */
        ModelTest: {
            /** @example 0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef */
            selection?: string;
            entry?: components["schemas"]["ModelEntry"];
        };
        /** @description A model and its disclosure details. The ID identifies the choice for approval. */
        ModelSelection: {
            id: string;
            /**
             * @example openai
             * @enum {string}
             */
            protocol: "openai" | "claude";
            /** @example https://model.example.com/v1 */
            endpoint: string;
            /** @example sample */
            name: string;
            provider: string;
            country: string;
            eligible: boolean;
            hasKey: boolean;
        };
        /** @description Account settings without credentials. When present, effective is the ID to review before approval. */
        ModelState: {
            /** @example true */
            allowOwn: boolean;
            /** @example false */
            enabled: boolean;
            /** @example false */
            exhausted: boolean;
            operator?: components["schemas"]["ModelSelection"];
            own?: components["schemas"]["ModelSelection"];
            /** @example 0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef */
            effective?: string;
            /**
             * @example success
             * @enum {string}
             */
            diagnostic?: "success" | "refused" | "unknown" | "invalidAddress" | "unreachable" | "schema" | "tools" | "limited" | "truncated" | "budget" | "inconclusive";
        };
        /** @description An error with a stable code. */
        Problem: {
            /**
             * @description A short text.
             * @example Not found
             */
            title: string;
            /**
             * @description The HTTP status.
             * @example 404
             */
            status: number;
            /**
             * @description More about this case.
             * @example The mailbox is full.
             */
            detail?: string;
            code: components["schemas"]["ProblemCode"];
            saved?: components["schemas"]["SavedEntry"];
        };
        /**
         * @description What went wrong.
         * @example not_found
         * @enum {string}
         */
        ProblemCode: "unauthenticated" | "forbidden" | "not_found" | "invalid_request" | "too_large" | "rate_limited" | "method_not_allowed" | "internal" | "unavailable" | "mailbox_limit" | "mailbox_exists" | "host_not_allowed" | "connect_failed" | "tls_failed" | "sign_in_failed" | "inbox_unavailable" | "mailbox_unavailable" | "message_gone" | "move_not_supported" | "archive_unknown" | "action_open" | "destination_changed" | "trash_unknown" | "scan_needed" | "recipient_unknown" | "sender_unknown" | "drafts_unknown" | "draft_unconfirmed" | "summary_not_failed" | "model_unavailable" | "model_budget" | "model_disabled" | "model_unusable" | "rule_limit" | "push_off" | "push_subscription_limit" | "folder_not_allowed" | "folder_unavailable" | "not_convertible" | "saved_entry_exists" | "saved_entry_ambiguous" | "run_open";
        /**
         * @description A language of Inbox Agent.
         * @example de-DE
         * @enum {string}
         */
        Locale: "en-US" | "de-DE";
        /** @description The signed-in person. */
        Me: {
            /**
             * @description Mark mail read on Done.
             * @example true
             */
            mark_read_on_done?: boolean;
            /**
             * Format: uuid
             * @description The id.
             * @example 01945c6e-7b3a-7c1e-9d2f-1a2b3c4d5e6f
             */
            id: string;
            /**
             * @description The address the provider verified.
             * @example user@example.com
             */
            email: string;
            /**
             * @description The display name. Empty without one.
             * @example Alex
             */
            name: string;
            /**
             * Format: uuid
             * @description The version of the profile picture, for /auth/v1/accounts/{id}/pictures/{picture_version}. Left out without a picture.
             * @example 01945c6e-7b3a-7c1e-9d2f-1a2b3c4d5e70
             */
            picture_version?: string;
            locale: components["schemas"]["Locale"];
            /**
             * @description An IANA time zone.
             * @example Europe/Berlin
             */
            time_zone: string;
            /**
             * @description Whether the current choice is approved and available for replies.
             * @example true
             */
            model_configured: boolean;
            /**
             * @description Whether account deletion requires mail.
             * @example false
             */
            smtp_enabled: boolean;
            /**
             * @description The key a browser subscribes with. Left out when notifications are off.
             * @example BNJxwH7YbXZ5ZbVv2yUEs4JOk7Lq3bX3nqXGxAQx6e3qYb0p9C4mY2lqkXw0m0J3x6Uu0m8x4yqWm1a2b3c4d5E
             */
            push_public_key?: string;
        };
        /** @description The account and settings of one person. */
        AccountExport: {
            /**
             * Format: uuid
             * @description The id.
             * @example 01945c6e-7b3a-7c1e-9d2f-1a2b3c4d5e6f
             */
            id: string;
            /**
             * @description The address of the account.
             * @example user@example.com
             */
            email: string;
            /**
             * @description The display name. Left out without one.
             * @example Alex
             */
            display_name?: string;
            /**
             * Format: byte
             * @description The profile picture as a JPEG in Base64. Left out without one.
             * @example /9j/2w==
             */
            picture_jpeg?: string;
            locale: components["schemas"]["Locale"];
            /**
             * @description An IANA time zone.
             * @example Europe/Berlin
             */
            time_zone: string;
            sign_in: components["schemas"]["ExportedSignIn"];
            /**
             * @description The linked accounts at the provider.
             * @example []
             */
            identities: components["schemas"]["ExportedIdentity"][];
            /**
             * @description The API keys, without the keys themselves.
             * @example []
             */
            api_keys: components["schemas"]["ExportedKey"][];
        };
        /** @description The ways to sign in, without a secret. */
        ExportedSignIn: {
            /**
             * @description Whether the account has a password.
             * @example false
             */
            password_set: boolean;
            /**
             * @description Whether a second factor is on.
             * @example true
             */
            totp_enabled: boolean;
            /** @description When each passkey was added. */
            passkeys: string[];
        };
        /** @description A linked account at the provider. */
        ExportedIdentity: {
            /**
             * @description The provider.
             * @example https://id.example.com
             */
            issuer: string;
            /**
             * @description The id of the person at the provider.
             * @example 8f0c
             */
            subject: string;
            /**
             * @description The address at the provider.
             * @example user@example.com
             */
            email?: string;
            /**
             * Format: date-time
             * @description When it was linked.
             * @example 2026-12-28T10:00:00Z
             */
            linked_at: string;
        };
        /** @description What an API key is called and may do. */
        ExportedKey: {
            /**
             * @description The name.
             * @example Home server
             */
            name: string;
            /**
             * @description read or write.
             * @example read
             */
            scope: string;
            /**
             * Format: date-time
             * @description When it was made.
             * @example 2026-12-28T10:00:00Z
             */
            created_at: string;
            /**
             * Format: date-time
             * @description When it was last used.
             * @example 2026-12-28T10:00:00Z
             */
            last_used_at?: string;
            /**
             * Format: date-time
             * @description When it ends.
             * @example 2027-12-28T10:00:00Z
             */
            expires_at?: string;
        };
        /** @description The settings to change. */
        MeUpdate: {
            /**
             * @description Mark mail read on Done.
             * @example true
             */
            mark_read_on_done?: boolean;
            locale?: components["schemas"]["Locale"];
            /**
             * @description An IANA time zone.
             * @example Europe/Berlin
             */
            time_zone?: string;
        };
        /**
         * @description How the connection is encrypted. tls is port 993, starttls is port 143.
         * @example tls
         * @enum {string}
         */
        Security: "tls" | "starttls";
        /**
         * @description After sign_in_failed nothing is tried until the person enters the password again.
         * @example active
         * @enum {string}
         */
        MailboxState: "active" | "sign_in_failed";
        /** @description A connected mailbox. */
        Mailbox: {
            /**
             * Format: uuid
             * @description The id.
             * @example 01945c6e-7b3a-7c1e-9d2f-1a2b3c4d5e6f
             */
            id: string;
            /**
             * @description The name you gave it.
             * @example Private
             */
            name: string;
            /**
             * @description The IMAP server.
             * @example mail.example.com
             */
            host: string;
            /**
             * @description The port.
             * @example 993
             */
            port: number;
            security: components["schemas"]["Security"];
            /**
             * @description The sign-in name.
             * @example user@example.com
             */
            username: string;
            state: components["schemas"]["MailboxState"];
            /**
             * @description Allow service folders below the archive for future archive actions. Off initially.
             * @example false
             */
            sort_by_service?: boolean;
            /**
             * Format: int32
             * @description Minimum observed messages per service. Initially five.
             * @example 5
             */
            service_minimum?: number;
            /**
             * @description Existing folder for personal mail. An empty string clears the choice.
             * @example Archive/People
             */
            people_folder?: string;
            /**
             * @description Where archive moves a mail.
             * @example Archive
             */
            archive_folder?: string;
            /**
             * @description Where a draft is saved.
             * @example Drafts
             */
            drafts_folder?: string;
            /**
             * @description The From of a draft. The sign-in name when it is an address and no other one is stored.
             * @example user@example.com
             */
            sender_address?: string;
            /**
             * @description The folders the model may propose.
             * @example [
             *       "Invoices"
             *     ]
             */
            proposal_folders: string[];
            /**
             * @description Whether the server can move mail.
             * @example true
             */
            move_supported: boolean;
            /**
             * Format: date-time
             * @description The last look for mail.
             * @example 2026-12-25T08:00:00Z
             */
            last_synced_at?: string;
            /**
             * @description Why the last look failed.
             * @example connect_failed
             */
            error_code?: string;
        };
        /** @description The mailboxes of the person. */
        MailboxList: {
            /**
             * @description The mailboxes.
             * @example []
             */
            items: components["schemas"]["Mailbox"][];
        };
        /** @description How to reach a mailbox. */
        MailboxCreate: {
            /**
             * @description A name for you.
             * @example Private
             */
            name: string;
            /**
             * @description The IMAP server.
             * @example mail.example.com
             */
            host: string;
            /**
             * @description 993 with tls or 143 with starttls.
             * @example 993
             */
            port: number;
            security: components["schemas"]["Security"];
            /**
             * @description The sign-in name.
             * @example user@example.com
             */
            username: string;
            /**
             * Format: password
             * @description The password.
             * @example secret
             */
            password: string;
        };
        /** @description What to change. */
        MailboxUpdate: {
            /**
             * @description A name for you.
             * @example Private
             */
            name?: string;
            /**
             * Format: password
             * @description The new password.
             * @example secret
             */
            password?: string;
            /**
             * @description Allow service folders below the archive for future archive actions. Off initially.
             * @example false
             */
            sort_by_service?: boolean;
            /**
             * Format: int32
             * @description Minimum observed messages per service. Initially five.
             * @example 5
             */
            service_minimum?: number;
            /**
             * @description Existing folder for personal mail. An empty string clears the choice.
             * @example Archive/People
             */
            people_folder?: string;
            /**
             * @description Where archive moves a mail.
             * @example Archive
             */
            archive_folder?: string;
            /**
             * @description Where a draft is saved.
             * @example Drafts
             */
            drafts_folder?: string;
            /**
             * @description The From of a draft, a bare mail address.
             * @example user@example.com
             */
            sender_address?: string;
            /**
             * @description The folders the model may propose.
             * @example [
             *       "Invoices"
             *     ]
             */
            proposal_folders?: string[];
        };
        /** @description A folder of a mailbox. */
        Folder: {
            /**
             * @description Hierarchy separator or empty for flat folders.
             * @example /
             */
            separator?: string;
            /**
             * @description Server marks it as junk.
             * @example false
             */
            junk?: boolean;
            /**
             * @description The name at the server.
             * @example Archive
             */
            name: string;
            /**
             * @description The server marks it as the archive.
             * @example true
             */
            archive: boolean;
            /**
             * @description The server marks it as the trash.
             * @example false
             */
            trash: boolean;
            /**
             * @description The server marks it for drafts.
             * @example false
             */
            drafts: boolean;
        };
        ArchiveDestination: {
            /** @example Archive/GitHub */
            folder: string;
            /** @example true */
            create: boolean;
            /**
             * Format: int64
             * @example 5
             */
            count: number;
        };
        ArchiveSort: {
            /** Format: uuid */
            id: string;
            /**
             * @example preview
             * @enum {string}
             */
            state: "scan" | "resolving" | "preview" | "running" | "stopped" | "failed" | "done" | "undo" | "undone";
            /**
             * Format: int64
             * @example 7
             */
            total: number;
            /**
             * @description Includes moves whose reply was lost.
             * @example true
             */
            can_undo?: boolean;
            /**
             * Format: int64
             * @example 5
             */
            moved: number;
            /**
             * Format: int64
             * @example 2
             */
            skipped: number;
            /**
             * Format: int64
             * @example 0
             */
            returned: number;
            /** @description A live sample of the messages to move. Not persisted. */
            sample?: components["schemas"]["CleanupSample"][];
            destinations: components["schemas"]["ArchiveDestination"][];
            /** @example destination_changed */
            error_code?: string;
        };
        ServicePreview: {
            /**
             * Format: int32
             * @example 5
             */
            minimum?: number;
            /** @example Archive/People */
            people_folder?: string;
            /** @example GitHub */
            search?: string;
            /** @example 20 */
            limit?: number;
            /**
             * Format: uuid
             * @example 01945c6e-7b3a-7c1e-9d2f-1a2b3c4d5e6f
             */
            cursor?: string;
        };
        Regroup: {
            senders: string[];
            /** Format: uuid */
            destination?: string;
            name?: string;
        };
        ServiceChange: {
            /** @example GitHub */
            name: string;
            /**
             * @example service
             * @enum {string}
             */
            kind: "service" | "person" | "excluded";
            /** @example Archive/Work */
            folder_override?: string;
        };
        Service: {
            /** Format: uuid */
            id: string;
            settings: components["schemas"]["ServiceChange"];
            /**
             * Format: int64
             * @example 7
             */
            count: number;
            senders: string[];
            /**
             * @description Empty when no safe folder can be resolved.
             * @example Archive/GitHub
             */
            folder: string;
            /** @example true */
            create: boolean;
        };
        ServicePage: {
            /** @example true */
            supported: boolean;
            items: components["schemas"]["Service"][];
            /** Format: uuid */
            next_cursor?: string;
        };
        /** @description The folders without the inbox. */
        FolderList: {
            /**
             * @description Whether the server supports MOVE and the selected archive can contain service folders.
             * @example true
             */
            service_sort_supported?: boolean;
            /**
             * @description The folders.
             * @example []
             */
            items: components["schemas"]["Folder"][];
            /**
             * @description Whether the server can move mail.
             * @example true
             */
            move_supported: boolean;
        };
        /**
         * @description What a message is.
         * @example needs_you
         * @enum {string}
         */
        Category: "needs_you" | "info" | "newsletter" | "automated";
        /**
         * @description A category, or the messages without a summary.
         * @example needs_you
         * @enum {string}
         */
        Group: "needs_you" | "info" | "newsletter" | "automated" | "not_summarized";
        /** @description How many messages each group has. A message counts in its category. The messages of lists count as automated unless a rule says otherwise. */
        DayCounts: {
            /**
             * @description Messages that need you.
             * @example 2
             */
            needs_you: number;
            /**
             * @description Good to know.
             * @example 5
             */
            info: number;
            /**
             * @description Newsletters and advertising.
             * @example 7
             */
            newsletter: number;
            /**
             * @description Automatic messages.
             * @example 600
             */
            automated: number;
            /**
             * @description Without a summary.
             * @example 1
             */
            not_summarized: number;
        };
        /** @description The messages of one mailing list on one day. */
        DayList: {
            /**
             * @description The List-Id.
             * @example project.example.github.com
             */
            list_id: string;
            /**
             * @description All messages of the day.
             * @example 412
             */
            count: number;
            /**
             * @description Not read yet.
             * @example 400
             */
            unread: number;
            /**
             * @description Still in the inbox.
             * @example 410
             */
            in_inbox: number;
            /**
             * @description Messages with a proposal that waits for a click.
             * @example 400
             */
            open_proposals: number;
        };
        /** @description One day. */
        Day: {
            /**
             * @description Done moves for this day.
             * @example []
             */
            finished?: components["schemas"]["Finished"][];
            /**
             * Format: date
             * @description The day.
             * @example 2026-12-25
             */
            date: string;
            counts: components["schemas"]["DayCounts"];
            /**
             * @description The lists, the largest first.
             * @example []
             */
            lists: components["schemas"]["DayList"][];
            /**
             * @description The mailboxes with their state.
             * @example []
             */
            mailboxes: components["schemas"]["Mailbox"][];
            /**
             * @description What the rules did by themselves with the mail of the day, one entry per rule.
             * @example []
             */
            automatic: components["schemas"]["DayAutomatic"][];
        };
        /** @description What one rule did by itself with the mail of one day. */
        DayAutomatic: {
            /**
             * Format: uuid
             * @description Left out for a deleted rule.
             * @example 01945c6e-7b3a-7c1e-9d2f-1a2b3c4d5e72
             */
            rule_id?: string;
            /**
             * @description Mails that are done.
             * @example 412
             */
            done: number;
            /**
             * @description Mails that failed.
             * @example 0
             */
            failed: number;
            /**
             * @description Mails that can be undone.
             * @example 412
             */
            undoable: number;
        };
        /**
         * @description What happens in the mailbox.
         * @example archive
         * @enum {string}
         */
        ActionKind: "archive" | "move" | "mark_read";
        /**
         * @description Only a click turns proposed into confirmed.
         * @example proposed
         * @enum {string}
         */
        ActionState: "proposed" | "confirmed" | "done" | "failed" | "dismissed" | "obsolete";
        /** @description An action on a message. */
        Action: {
            /**
             * @description Move requested with Done.
             * @example true
             */
            is_done_action?: boolean;
            /**
             * Format: uuid
             * @description The id.
             * @example 01945c6e-7b3a-7c1e-9d2f-1a2b3c4d5e71
             */
            id: string;
            kind: components["schemas"]["ActionKind"];
            /**
             * @description The folder of a move.
             * @example Invoices
             */
            target_folder?: string;
            /**
             * @description Who proposed it.
             * @example model
             * @enum {string}
             */
            proposed_by: "model" | "person" | "rule";
            state: components["schemas"]["ActionState"];
            /**
             * @description Why it failed.
             * @example move_not_supported
             */
            error_code?: string;
            /**
             * @description A rule does it without a click. Left out means no.
             * @example true
             */
            automatic?: boolean;
            /**
             * @description The mail is also marked as read. Left out means no.
             * @example false
             */
            also_mark_read?: boolean;
            undo_state?: components["schemas"]["UndoState"];
            /**
             * @description Why the undo failed.
             * @example message_gone
             */
            undo_error_code?: string;
        };
        /**
         * @description Undo status for Done or an automatic rule action.
         * @example done
         * @enum {string}
         */
        UndoState: "requested" | "done" | "failed";
        /** @description Archive preview seen before the click. Omit for ordinary single-folder archiving. */
        ExpectedArchive: {
            /**
             * @description Expected destination.
             * @example Archive
             */
            folder: string;
            /**
             * @description Whether the preview indicated a missing folder. This grants no permission.
             * @example false
             */
            create: boolean;
        };
        /** @description An action of your own choice. */
        ActionCreate: {
            expected_archive?: components["schemas"]["ExpectedArchive"];
            kind: components["schemas"]["ActionKind"];
            /**
             * @description Required for move and only for move.
             * @example Invoices
             */
            target_folder?: string;
        };
        /** @description One action for several messages. */
        ActionsCreate: {
            /** @description For archive submissions or confirmations only. One preview per ID in request order. */
            expected_archives?: components["schemas"]["ExpectedArchive"][];
            /**
             * @description For Done use move with one choice per message in order.
             * @example [
             *       {
             *         "folder": "Archive"
             *       }
             *     ]
             */
            done?: components["schemas"]["DoneChoice"][];
            /**
             * @description The messages.
             * @example [
             *       "01945c6e-7b3a-7c1e-9d2f-1a2b3c4d5e70"
             *     ]
             */
            message_ids: string[];
            kind: components["schemas"]["ActionKind"];
            /**
             * @description Required for move and only for move.
             * @example Invoices
             */
            target_folder?: string;
        };
        /** @description Expected destination or an explicit replacement. */
        DoneChoice: {
            /**
             * @description Whether filing requires a new service folder.
             * @example false
             */
            create?: boolean;
            /**
             * @description Destination.
             * @example Archive
             */
            folder: string;
            /**
             * @description Explicit picker choice.
             * @example false
             */
            override?: boolean;
            /**
             * @description Remember the picker choice.
             * @example false
             */
            remember?: boolean;
            timing?: components["schemas"]["DoneTiming"];
            /**
             * Format: uuid
             * @description Only for one message with remember: the saved entry of the other timing for the same sender or list. It is removed.
             * @example 01945c6e-7b3a-7c1e-9d2f-1a2b3c4d5e75
             */
            replaces?: string;
        };
        /**
         * @description When a remembered folder is used. finish only selects it for Done and is the default. arrival moves new mail without a click.
         * @example finish
         * @enum {string}
         */
        DoneTiming: "finish" | "arrival";
        /** @description Identity of a saved choice. kind names the collection that holds the id. */
        SavedEntry: {
            /**
             * @description A remembered folder or a rule.
             * @example done_folder
             * @enum {string}
             */
            kind: "done_folder" | "rule";
            /**
             * Format: uuid
             * @description The id in its collection.
             * @example 01945c6e-7b3a-7c1e-9d2f-1a2b3c4d5e75
             */
            id: string;
        };
        /** @description How to change when a saved folder is used. */
        Conversion: {
            /**
             * @description The new folder. Left out keeps the folder.
             * @example Archive/Invoices
             */
            folder?: string;
            /**
             * Format: uuid
             * @description The existing entry of the other timing that gets the folder.
             * @example 01945c6e-7b3a-7c1e-9d2f-1a2b3c4d5e72
             */
            replaces?: string;
        };
        /** @description A folder that Done selects for mail of one sender or list. */
        DoneFolder: {
            /**
             * Format: uuid
             * @description The id.
             * @example 01945c6e-7b3a-7c1e-9d2f-1a2b3c4d5e75
             */
            id: string;
            /**
             * Format: uuid
             * @description The mailbox.
             * @example 01945c6e-7b3a-7c1e-9d2f-1a2b3c4d5e6f
             */
            mailbox_id: string;
            /**
             * @description What the key is.
             * @example sender
             * @enum {string}
             */
            key_kind: "sender" | "list";
            /**
             * @description The address or the List-Id in lower case.
             * @example billing@example.com
             */
            key_value: string;
            /**
             * @description Destination. It can be missing at the server by now.
             * @example Archive/Invoices
             */
            folder: string;
            /**
             * @description Done selects the folder.
             * @example true
             */
            enabled: boolean;
        };
        /** @description A page of remembered folders. */
        DoneFolderPage: {
            /**
             * @description The remembered folders.
             * @example []
             */
            items: components["schemas"]["DoneFolder"][];
            /**
             * @description Left out on the last page.
             * @example MDE5NDVjNmUtN2IzYS03YzFlLTlkMmYtMWEyYjNjNGQ1ZTc1
             */
            next_cursor?: string;
        };
        /** @description A change of a remembered folder. At least one field is set. */
        DoneFolderUpdate: {
            /**
             * @description The new folder.
             * @example Archive/Invoices
             */
            folder?: string;
            /**
             * @description Done selects the folder.
             * @example true
             */
            enabled?: boolean;
        };
        /** @description The remembered folder for the List-Id of the mail, or for its sender without one. */
        DonePreference: {
            /**
             * Format: uuid
             * @description The id of the remembered folder.
             * @example 01945c6e-7b3a-7c1e-9d2f-1a2b3c4d5e75
             */
            id: string;
            /**
             * @description Its folder.
             * @example Archive/Invoices
             */
            folder: string;
            /**
             * @description Done selects the folder.
             * @example true
             */
            enabled: boolean;
        };
        /** @description The one rule that moves new mail of exactly this sender or list in this mailbox. */
        DoneArrivalRule: {
            /**
             * Format: uuid
             * @description The id of the rule.
             * @example 01945c6e-7b3a-7c1e-9d2f-1a2b3c4d5e72
             */
            id: string;
            /**
             * @description Its folder.
             * @example Archive/Invoices
             */
            folder: string;
            /**
             * @description The rule acts without a click.
             * @example true
             */
            automatic: boolean;
        };
        /** @description The first other rule that moves this mail, looking past arrival_rule. Without arrival_rule Done selects its folder and not the remembered one. */
        DoneOtherRule: {
            /**
             * Format: uuid
             * @description The id of the rule.
             * @example 01945c6e-7b3a-7c1e-9d2f-1a2b3c4d5e73
             */
            id: string;
            /**
             * @description Its folder.
             * @example Archive/Cloud
             */
            folder: string;
        };
        /** @description Current destination for Done. */
        Done: {
            /**
             * @description Use this preview for archive actions too.
             * @example true
             */
            sort_by_service?: boolean;
            /**
             * @description Whether filing requires a new service folder.
             * @example false
             */
            create?: boolean;
            /**
             * @description Mailbox supports MOVE.
             * @example true
             */
            move_supported?: boolean;
            /**
             * @description Configured archive.
             * @example Archive
             */
            archive_folder?: string;
            /**
             * @description Destination.
             * @example Archive
             */
            folder: string;
            /**
             * @description How the folder was chosen.
             * @example rule
             * @enum {string}
             */
            source: "rule" | "list" | "sender" | "service" | "person" | "archive";
            /**
             * @description A destination is configured and MOVE supported. Checked live before submission.
             * @example true
             */
            available: boolean;
            /**
             * @description No reply detected for mail needing attention.
             * @example false
             */
            warning: boolean;
            preference?: components["schemas"]["DonePreference"];
            arrival_rule?: components["schemas"]["DoneArrivalRule"];
            other_rule?: components["schemas"]["DoneOtherRule"];
        };
        /** @description A completed Done action. */
        Finished: {
            /**
             * Format: uuid
             * @description Action id.
             * @example 01945c6e-7b3a-7c1e-9d2f-1a2b3c4d5e71
             */
            id: string;
            /**
             * @description Message subject.
             * @example Receipt
             */
            subject: string;
            /**
             * @description Destination.
             * @example Archive
             */
            folder: string;
            undo_state?: components["schemas"]["UndoState"];
        };
        /** @description A sender selected in the inbox scan. */
        SenderFolder: {
            /**
             * Format: uuid
             * @description Sender id.
             * @example 01945c6e-7b3a-7c1e-9d2f-1a2b3c4d5e71
             */
            id: string;
            /**
             * @description Destination.
             * @example Archive
             */
            folder: string;
        };
        /** @description Proposals. */
        ActionIDs: {
            /** @description For archive submissions or confirmations only. One preview per ID in request order. */
            expected_archives?: components["schemas"]["ExpectedArchive"][];
            /**
             * @description The ids of the actions.
             * @example [
             *       "01945c6e-7b3a-7c1e-9d2f-1a2b3c4d5e71"
             *     ]
             */
            ids: string[];
        };
        /** @description What happened to one id. */
        Result: {
            /**
             * Format: uuid
             * @description Confirmed action.
             * @example 01945c6e-7b3a-7c1e-9d2f-1a2b3c4d5e71
             */
            action_id?: string;
            saved?: components["schemas"]["SavedEntry"];
            done?: components["schemas"]["Done"];
            /**
             * Format: uuid
             * @description The id of the request.
             * @example 01945c6e-7b3a-7c1e-9d2f-1a2b3c4d5e71
             */
            id: string;
            /**
             * @description not_open means that the proposal is already decided or gone.
             * @example confirmed
             * @enum {string}
             */
            result: "confirmed" | "dismissed" | "undo_requested" | "not_found" | "not_open" | "move_not_supported" | "archive_unknown" | "action_open" | "destination_changed" | "folder_unavailable" | "mailbox_unavailable" | "sign_in_failed";
        };
        /** @description One result per id. */
        ResultList: {
            /**
             * @description The results in the order of the request.
             * @example []
             */
            items: components["schemas"]["Result"][];
        };
        /**
         * @description grouped is a message of a list, which gets no summary. ruled is a message that a rule decided, which gets no summary either. The model sees both only when a person asks for a reply.
         * @example summarized
         * @enum {string}
         */
        MessageState: "pending" | "summarized" | "failed" | "grouped" | "ruled";
        /** @description What is stored about a mail. */
        Message: {
            done?: components["schemas"]["Done"];
            /**
             * Format: uuid
             * @description The id.
             * @example 01945c6e-7b3a-7c1e-9d2f-1a2b3c4d5e70
             */
            id: string;
            /**
             * Format: uuid
             * @description The mailbox.
             * @example 01945c6e-7b3a-7c1e-9d2f-1a2b3c4d5e6f
             */
            mailbox_id: string;
            /**
             * @description The name of the sender.
             * @example Jamie
             */
            sender_name: string;
            /**
             * @description The address of the sender.
             * @example jamie@example.com
             */
            sender_address: string;
            /**
             * @description The subject.
             * @example Invoice 42
             */
            subject: string;
            /**
             * Format: date-time
             * @description When it arrived.
             * @example 2026-12-25T08:00:00Z
             */
            received_at: string;
            /**
             * @description Read in the mailbox.
             * @example false
             */
            seen: boolean;
            /**
             * @description Still in the inbox.
             * @example true
             */
            in_inbox: boolean;
            state: components["schemas"]["MessageState"];
            category?: components["schemas"]["Category"];
            /**
             * @description The summary of the model.
             * @example An invoice of 42 euros is due on January 8.
             */
            summary?: string;
            /**
             * @description The model of the summary.
             * @example llama3.2:3b
             */
            model?: string;
            /**
             * @description The List-Id.
             * @example project.example.github.com
             */
            list_id?: string;
            /**
             * @description Why GitHub sent it. Several reasons are separated by spaces.
             * @example mention subscribed
             */
            github_reason?: string;
            github_kind?: components["schemas"]["GitHubKind"];
            /**
             * @description The owner of the repository, from the List-Id.
             * @example example
             */
            github_owner?: string;
            /**
             * @description The repository, from the List-Id.
             * @example project
             */
            github_repository?: string;
            /**
             * @description The addresses of To and Cc.
             * @example [
             *       "user@example.com"
             *     ]
             */
            recipients: string[];
            /**
             * Format: uuid
             * @description The rule that decided.
             * @example 01945c6e-7b3a-7c1e-9d2f-1a2b3c4d5e72
             */
            rule_id?: string;
            action?: components["schemas"]["Action"];
        };
        /** @description A page of messages. */
        MessagePage: {
            /**
             * @description The messages.
             * @example []
             */
            items: components["schemas"]["Message"][];
            /**
             * @description Left out on the last page.
             * @example MTc5ODE5MjgwMDAwMDAwMCww
             */
            next_cursor?: string;
        };
        /** @description The text of a mail. */
        Content: {
            /**
             * @description Plain text.
             * @example Hello, the invoice is attached.
             */
            text: string;
            /**
             * @description The mail is longer than what was read.
             * @example false
             */
            truncated: boolean;
        };
        /** @description A new folder. */
        FolderCreate: {
            /**
             * @description The name without the separator of the server.
             * @example GitHub
             */
            name: string;
            /**
             * @description The folder it goes into.
             * @example Archive
             */
            parent?: string;
        };
        /**
         * @description What a mail of GitHub is about.
         * @example release
         * @enum {string}
         */
        GitHubKind: "issue" | "pull_request" | "release" | "ci";
        /**
         * @description What a rule proposes. keep leaves the mail in the inbox.
         * @example keep
         * @enum {string}
         */
        RuleAction: "keep" | "archive" | "move" | "mark_read";
        /** @description The conditions of a rule, all of which must match, and what the rule says about the mail. At least one condition is set. Upper and lower case do not matter. */
        RuleInput: {
            /**
             * Format: uuid
             * @description Only this mailbox. Required for move.
             * @example 01945c6e-7b3a-7c1e-9d2f-1a2b3c4d5e6f
             */
            mailbox_id?: string;
            /**
             * @description An address or a domain with its subdomains.
             * @example notifications@github.com
             */
            sender?: string;
            /**
             * @description An address or a domain of To or Cc.
             * @example team@example.com
             */
            recipient?: string;
            /**
             * @description Text the subject holds.
             * @example Release
             */
            subject?: string;
            /**
             * @description The List-Id.
             * @example project.example.github.com
             */
            list_id?: string;
            /**
             * @description The owner of the repository.
             * @example example
             */
            github_owner?: string;
            /**
             * @description The repository. Needs its owner.
             * @example project
             */
            github_repository?: string;
            /**
             * @description One reason GitHub names.
             * @example mention
             */
            github_reason?: string;
            github_kind?: components["schemas"]["GitHubKind"];
            category: components["schemas"]["Category"];
            action: components["schemas"]["RuleAction"];
            /**
             * @description Required for move and only for move.
             * @example GitHub
             */
            target_folder?: string;
            /**
             * @description Notify by web push about a new mail that matches. Only for the action keep, off when left out.
             * @example false
             */
            notify?: boolean;
            /**
             * @description Only for archive and move: also mark the mail as read. Left out means no.
             * @example false
             */
            also_mark_read?: boolean;
        };
        /**
         * @description Where a new rule goes in the order.
         * @example last
         * @enum {string}
         */
        RulePlace: "first" | "last";
        /** @description A new rule. */
        RuleCreate: components["schemas"]["RuleInput"] & {
            place: components["schemas"]["RulePlace"];
        };
        /** @description A rule to try. */
        RulePreviewRequest: components["schemas"]["RuleInput"] & {
            place?: components["schemas"]["RulePlace"];
            /**
             * Format: uuid
             * @description The rule that is changed.
             * @example 01945c6e-7b3a-7c1e-9d2f-1a2b3c4d5e72
             */
            rule_id?: string;
        };
        /** @description A rule. */
        Rule: components["schemas"]["RuleInput"] & {
            /**
             * Format: uuid
             * @description The id.
             * @example 01945c6e-7b3a-7c1e-9d2f-1a2b3c4d5e72
             */
            id: string;
            /**
             * @description The rule acts without a click.
             * @example false
             */
            automatic: boolean;
            /**
             * @description Only while the rule is held: the mails that wait for your answer.
             * @example 1200
             */
            held_count?: number;
        };
        /** @description What a rule would have done in the last 7 days. */
        RuleEffect: {
            /**
             * @description Mails the rule decides.
             * @example 120
             */
            matches: number;
            /**
             * @description The newest 100 of them.
             * @example []
             */
            items: components["schemas"]["PreviewMessage"][];
        };
        /** @description A browser that gets notifications. */
        PushSubscription: {
            /**
             * Format: uuid
             * @description The id.
             * @example 01945c6e-7b3a-7c1e-9d2f-1a2b3c4d5e73
             */
            id: string;
            /**
             * @description The browser and its system.
             * @example Firefox, Linux
             */
            label: string;
            /**
             * @description The SHA-256 of the endpoint in hex, with which a browser finds its own entry.
             * @example 9f86d081884c7d659a2feaa0c55ad015a3bf4f1b2b0b822cd15d6c15b0f00a08
             */
            fingerprint: string;
            /**
             * Format: date-time
             * @description When the browser was added.
             * @example 2026-12-25T08:00:00Z
             */
            created_at: string;
        };
        /** @description The browsers of the person. */
        PushSubscriptionList: {
            /**
             * @description The browsers.
             * @example []
             */
            items: components["schemas"]["PushSubscription"][];
        };
        /** @description The push subscription as the browser gives it. */
        PushSubscriptionCreate: {
            /**
             * @description An https address at the push service.
             * @example https://push.example.com/send/abc123
             */
            endpoint: string;
            /**
             * @description The public key of the browser, Base64 URL form.
             * @example BNcRdreALRFXTkOOUHK1EtK2wtaz5Ry4YfYCA_0QTpQtUbVlUls0VJXg7A8u-Ts1XbjhazAkj7I99e8QcYP7DkM
             */
            p256dh: string;
            /**
             * @description The secret of the browser, Base64 URL form.
             * @example tBHItJI5svbpez7KI4CCXg
             */
            auth: string;
            /**
             * @description The browser and its system.
             * @example Firefox, Linux
             */
            label: string;
        };
        /** @description The rules in their order. */
        RuleList: {
            /**
             * @description The rules.
             * @example []
             */
            items: components["schemas"]["Rule"][];
        };
        /** @description The new place. */
        RuleMove: {
            /**
             * @description The place in the list from 0.
             * @example 0
             */
            index: number;
        };
        /** @description A mail a rule matches. */
        PreviewMessage: {
            /**
             * Format: uuid
             * @description The id.
             * @example 01945c6e-7b3a-7c1e-9d2f-1a2b3c4d5e70
             */
            id: string;
            /**
             * @description The name of the sender.
             * @example Jamie
             */
            sender_name: string;
            /**
             * @description The address of the sender.
             * @example jamie@example.com
             */
            sender_address: string;
            /**
             * @description The subject.
             * @example Invoice 42
             */
            subject: string;
            /**
             * Format: date-time
             * @description When it arrived.
             * @example 2026-12-25T08:00:00Z
             */
            received_at: string;
        };
        /** @description What a rule would match. */
        RulePreview: {
            /**
             * @description Mails that match.
             * @example 12
             */
            matches: number;
            /**
             * @description Those of them that an earlier rule decides.
             * @example 2
             */
            decided_earlier: number;
            /**
             * @description The newest 5 matches.
             * @example []
             */
            sample: components["schemas"]["PreviewMessage"][];
        };
        /** @description A decision a suggestion rests on. */
        RuleDecision: {
            /**
             * Format: uuid
             * @description The mail.
             * @example 01945c6e-7b3a-7c1e-9d2f-1a2b3c4d5e70
             */
            message_id: string;
            /**
             * @description The name of the sender.
             * @example Jamie
             */
            sender_name: string;
            /**
             * @description The address of the sender.
             * @example jamie@example.com
             */
            sender_address: string;
            /**
             * @description The subject.
             * @example Weekly news
             */
            subject: string;
            /**
             * Format: date-time
             * @description When you decided.
             * @example 2026-12-25T08:00:00Z
             */
            decided_at: string;
            action: components["schemas"]["RuleAction"];
        };
        /** @description A rule the decisions point to. */
        RuleSuggestion: {
            /**
             * @description The hash of the conditions and the action.
             * @example 9f86d081884c7d659a2feaa0c55ad015a3bf4f1b2b0b822cd15d6c15b0f00a08
             */
            id: string;
            rule: components["schemas"]["RuleCreate"];
            /** @description The 5 latest decisions, the newest first. */
            decisions: components["schemas"]["RuleDecision"][];
        };
        /** @description The suggestions. */
        RuleSuggestionList: {
            /**
             * @description The suggestions.
             * @example []
             */
            items: components["schemas"]["RuleSuggestion"][];
        };
        /**
         * @description What a scan does.
         * @example running
         * @enum {string}
         */
        ScanState: "running" | "done" | "failed";
        /** @description One reading of the whole inbox. */
        Scan: {
            state: components["schemas"]["ScanState"];
            /**
             * @description Mails that are read.
             * @example 400
             */
            read_count: number;
            /**
             * @description Mails to read.
             * @example 1200
             */
            total_count: number;
            /**
             * Format: date-time
             * @description When it was started.
             * @example 2026-12-25T08:00:00Z
             */
            started_at: string;
            /**
             * Format: date-time
             * @description When it ended.
             * @example 2026-12-25T08:01:00Z
             */
            finished_at?: string;
            /**
             * @description Why it failed.
             * @example connect_failed
             */
            error_code?: string;
        };
        /** @description The scans of a mailbox. Both are left out before the first one. */
        MailboxScan: {
            finished?: components["schemas"]["Scan"];
            current?: components["schemas"]["Scan"];
        };
        /** @description The mails of one address in the inbox, at the time of the scan. */
        Sender: {
            /**
             * @description Remembered Done folder.
             * @example Invoices
             */
            done_folder?: string;
            /**
             * Format: uuid
             * @description The id, which changes with the next scan.
             * @example 01945c6e-7b3a-7c1e-9d2f-1a2b3c4d5e72
             */
            id: string;
            /**
             * @description The name of the newest mail.
             * @example Weekly News
             */
            sender_name: string;
            /**
             * @description The address in lower case.
             * @example news@example.com
             */
            sender_address: string;
            /**
             * @description Mails in the inbox.
             * @example 120
             */
            total: number;
            /**
             * @description Not read yet.
             * @example 80
             */
            unread: number;
            /**
             * Format: date-time
             * @description The arrival of the oldest mail.
             * @example 2026-01-05T08:00:00Z
             */
            oldest: string;
            /**
             * Format: date-time
             * @description The arrival of the newest mail.
             * @example 2026-12-20T08:00:00Z
             */
            newest: string;
            /**
             * @description A mail names an address to unsubscribe.
             * @example true
             */
            unsubscribable: boolean;
        };
        /** @description A page of senders. */
        SenderPage: {
            /**
             * @description The senders.
             * @example []
             */
            items: components["schemas"]["Sender"][];
            /**
             * @description Left out on the last page.
             * @example MTIsMDE5NDVjNmUtN2IzYS03YzFlLTlkMmYtMWEyYjNjNGQ1ZTcy
             */
            next_cursor?: string;
        };
        /** @description The addresses a mail names to unsubscribe. Both can be left out. */
        Unsubscribe: {
            /**
             * @description An https address.
             * @example https://news.example.com/unsubscribe?u=1
             */
            web_url?: string;
            /**
             * @description A mailto address.
             * @example mailto:leave@news.example.com
             */
            mail_url?: string;
        };
        /**
         * @description What a cleanup does. delete moves the mails to the trash.
         * @example delete
         * @enum {string}
         */
        CleanupKind: "archive" | "move" | "mark_read" | "delete";
        /**
         * @description Only a click turns a preview into running.
         * @example running
         * @enum {string}
         */
        CleanupState: "preview" | "running" | "done" | "failed" | "stopped";
        /** @description Which mails and what happens to them. One of sender_id and older_than is required. With both, both must match. */
        CleanupCreate: {
            /**
             * @description Include service destinations for an archive cleanup.
             * @example true
             */
            preview_services?: boolean;
            kind: components["schemas"]["CleanupKind"];
            /**
             * @description Required for move and only for move.
             * @example Invoices
             */
            target_folder?: string;
            /**
             * Format: uuid
             * @description A sender of the list.
             * @example 01945c6e-7b3a-7c1e-9d2f-1a2b3c4d5e72
             */
            sender_id?: string;
            /**
             * Format: date
             * @description Arrived before the start of this day in the time zone of the person.
             * @example 2026-09-01
             */
            older_than?: string;
        };
        /** @description One mail of a preview. It is read from the server and not stored. */
        CleanupSample: {
            /**
             * @description The name of the sender.
             * @example Weekly News
             */
            sender_name: string;
            /**
             * @description The address of the sender.
             * @example news@example.com
             */
            sender_address: string;
            /**
             * @description The subject.
             * @example Issue 42
             */
            subject: string;
            /**
             * Format: date-time
             * @description When it arrived.
             * @example 2026-08-25T08:00:00Z
             */
            received_at: string;
        };
        /** @description A cleanup of an inbox. */
        Cleanup: {
            /**
             * @description A sorted archive cleanup has messages to return.
             * @example true
             */
            can_undo?: boolean;
            /**
             * Format: int64
             * @description Number returned to the inbox.
             * @example 5
             */
            returned?: number;
            /** @description Counts in a sorted archive preview. */
            destinations?: components["schemas"]["ArchiveDestination"][];
            /**
             * Format: uuid
             * @description The id.
             * @example 01945c6e-7b3a-7c1e-9d2f-1a2b3c4d5e73
             */
            id: string;
            kind: components["schemas"]["CleanupKind"];
            /**
             * @description Where the mails go.
             * @example Trash
             */
            target_folder?: string;
            /**
             * @description The chosen sender.
             * @example news@example.com
             */
            sender_address?: string;
            /**
             * Format: date
             * @description The chosen date.
             * @example 2026-09-01
             */
            older_than?: string;
            state: components["schemas"]["CleanupState"];
            /**
             * @description The counted mails.
             * @example 120
             */
            total_count: number;
            /**
             * @description Mails that are done.
             * @example 100
             */
            processed_count: number;
            /**
             * @description Processed mails that had left the inbox or could not be matched uniquely.
             * @example 2
             */
            skipped_count: number;
            /**
             * Format: date-time
             * @description When the preview was made.
             * @example 2026-12-25T08:00:00Z
             */
            created_at: string;
            /**
             * Format: date-time
             * @description When it ended.
             * @example 2026-12-25T08:01:00Z
             */
            finished_at?: string;
            /**
             * @description Why it failed.
             * @example scan_needed
             */
            error_code?: string;
            /**
             * @description Up to ten of the newest mails, only in the answer to a new preview.
             * @example []
             */
            sample?: components["schemas"]["CleanupSample"][];
        };
        /** @description The last cleanups of a mailbox. */
        CleanupList: {
            /**
             * @description The cleanups, the newest first.
             * @example []
             */
            items: components["schemas"]["Cleanup"][];
        };
        /** @description Which inbox the rule is applied to. */
        RuleRunCreate: {
            /**
             * @description Preview service folders for an archive rule.
             * @example true
             */
            preview_services?: boolean;
            /**
             * Format: uuid
             * @description The mailbox of the rule, or any for a rule of all.
             * @example 01945c6e-7b3a-7c1e-9d2f-1a2b3c4d5e6f
             */
            mailbox_id: string;
        };
        /**
         * @description Only a click turns preview into running. A count of nothing is done.
         * @example preview
         * @enum {string}
         */
        RuleRunState: "counting" | "preview" | "running" | "done" | "stopped" | "failed";
        /**
         * @description The undo of a run.
         * @example done
         * @enum {string}
         */
        RuleRunUndoState: "running" | "done" | "failed";
        /** @description A rule applied once to an inbox. */
        RuleRun: {
            /** @description Counts by destination for a sorted archive rule. */
            destinations?: components["schemas"]["ArchiveDestination"][];
            /**
             * Format: uuid
             * @description The id.
             * @example 01945c6e-7b3a-7c1e-9d2f-1a2b3c4d5e74
             */
            id: string;
            /**
             * Format: uuid
             * @description The mailbox.
             * @example 01945c6e-7b3a-7c1e-9d2f-1a2b3c4d5e6f
             */
            mailbox_id: string;
            /**
             * Format: uuid
             * @description Left out for a deleted rule.
             * @example 01945c6e-7b3a-7c1e-9d2f-1a2b3c4d5e72
             */
            rule_id?: string;
            kind: components["schemas"]["ActionKind"];
            /**
             * @description Where the mails go.
             * @example GitHub
             */
            target_folder?: string;
            /**
             * @description The mails are also marked as read.
             * @example false
             */
            also_mark_read: boolean;
            state: components["schemas"]["RuleRunState"];
            /**
             * @description Mails read while counting.
             * @example 400
             */
            read_count: number;
            /**
             * @description Mails to read while counting.
             * @example 1200
             */
            inbox_count: number;
            /**
             * @description The counted mails.
             * @example 320
             */
            total_count: number;
            /**
             * @description Mails that are done.
             * @example 100
             */
            processed_count: number;
            /**
             * @description Of those, mails that had left the inbox or were read before.
             * @example 2
             */
            skipped_count: number;
            undo_state?: components["schemas"]["RuleRunUndoState"];
            /**
             * @description Mails that are back.
             * @example 0
             */
            undone_count: number;
            /**
             * @description Mails the undo did not find.
             * @example 0
             */
            lost_count: number;
            /**
             * @description Mails an undo puts back, also those whose change was begun and not confirmed by the server.
             * @example 100
             */
            undoable_count: number;
            /**
             * Format: date-time
             * @description When the count was started.
             * @example 2026-12-25T08:00:00Z
             */
            created_at: string;
            /**
             * Format: date-time
             * @description When it ended.
             * @example 2026-12-25T08:01:00Z
             */
            finished_at?: string;
            /**
             * @description Why it or its undo failed.
             * @example run_outdated
             */
            error_code?: string;
        };
        /** @description The last runs. */
        RuleRunList: {
            /**
             * @description The runs, the newest first.
             * @example []
             */
            items: components["schemas"]["RuleRun"][];
        };
        /** @description Some mails of a run. */
        RuleRunSample: {
            /**
             * @description The newest first.
             * @example []
             */
            items: components["schemas"]["CleanupSample"][];
        };
        /** @description What the reply shall say. */
        ReplyProposalCreate: {
            /**
             * @description A note for the model.
             * @example Accept, but at 15:00.
             */
            note?: string;
        };
        /** @description A proposed reply. Only the text comes from the model. */
        ReplyProposal: {
            /**
             * @description Plain text to edit.
             * @example Hello, Thursday suits me.
             */
            text: string;
            /**
             * @description The name of the recipient.
             * @example Jamie
             */
            recipient_name?: string;
            /**
             * @description Where a draft goes.
             * @example jamie@example.com
             */
            recipient_address: string;
            /**
             * @description The recipient is another address than the sender's.
             * @example false
             */
            recipient_differs: boolean;
            /**
             * @description The subject of the draft.
             * @example Re: Lunch next week
             */
            subject: string;
        };
        /** @description The text of a draft. */
        DraftCreate: {
            /**
             * @description Plain text.
             * @example Hello, Thursday suits me.
             */
            text: string;
        };
        /** @description A saved draft. */
        Draft: {
            /**
             * @description The folder it is in.
             * @example Drafts
             */
            folder: string;
        };
    };
    responses: {
        /** @description Why the request failed. */
        Problem: {
            headers: {
                [name: string]: unknown;
            };
            content: {
                "application/problem+json": components["schemas"]["Problem"];
            };
        };
    };
    parameters: {
        /**
         * @description The mailbox.
         * @example 01945c6e-7b3a-7c1e-9d2f-1a2b3c4d5e6f
         */
        MailboxID: string;
        /**
         * @description The message.
         * @example 01945c6e-7b3a-7c1e-9d2f-1a2b3c4d5e70
         */
        MessageID: string;
        /**
         * @description The cleanup.
         * @example 01945c6e-7b3a-7c1e-9d2f-1a2b3c4d5e73
         */
        CleanupID: string;
        /**
         * @description The rule.
         * @example 01945c6e-7b3a-7c1e-9d2f-1a2b3c4d5e72
         */
        RuleID: string;
        /**
         * @description The remembered folder.
         * @example 01945c6e-7b3a-7c1e-9d2f-1a2b3c4d5e75
         */
        DoneFolderID: string;
        /**
         * @description The run of a rule.
         * @example 01945c6e-7b3a-7c1e-9d2f-1a2b3c4d5e74
         */
        RunID: string;
    };
    requestBodies: never;
    headers: never;
    pathItems: never;
}
export type $defs = Record<string, never>;
export interface operations {
    getModel: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /**
             * @description The current settings without credentials.
             *
             *     ```json
             *     {
             *       "allowOwn": true,
             *       "enabled": false,
             *       "exhausted": false,
             *       "effective": "0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef",
             *       "own": {
             *         "id": "0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef",
             *         "protocol": "openai",
             *         "endpoint": "https://model.example.com/v1",
             *         "name": "sample",
             *         "provider": "model.example.com",
             *         "country": "",
             *         "eligible": true,
             *         "hasKey": true
             *       }
             *     }
             *     ```
             */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ModelState"];
                };
            };
            default: components["responses"]["Problem"];
        };
    };
    saveModel: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /**
         * @description Personal endpoint and credentials. Set retain to true only to reuse the existing key for the same protocol and endpoint.
         *
         *     ```json
         *     {
         *       "protocol": "openai",
         *       "endpoint": "https://model.example.com/v1",
         *       "name": "sample",
         *       "retain": true
         *     }
         *     ```
         */
        requestBody: {
            content: {
                "application/json": components["schemas"]["ModelEntry"];
            };
        };
        responses: {
            /**
             * @description The current settings without credentials.
             *
             *     ```json
             *     {
             *       "allowOwn": true,
             *       "enabled": false,
             *       "exhausted": false,
             *       "effective": "0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef",
             *       "own": {
             *         "id": "0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef",
             *         "protocol": "openai",
             *         "endpoint": "https://model.example.com/v1",
             *         "name": "sample",
             *         "provider": "model.example.com",
             *         "country": "",
             *         "eligible": true,
             *         "hasKey": true
             *       }
             *     }
             *     ```
             */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ModelState"];
                };
            };
            default: components["responses"]["Problem"];
        };
    };
    removeModel: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description The current settings without credentials. */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    /**
                     * @example {
                     *       "allowOwn": true,
                     *       "enabled": false,
                     *       "exhausted": false
                     *     }
                     */
                    "application/json": components["schemas"]["ModelState"];
                };
            };
            default: components["responses"]["Problem"];
        };
    };
    testModel: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /** @description Supply either a draft entry or the current effective selection ID. */
        requestBody: {
            content: {
                /**
                 * @example {
                 *       "selection": "0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef"
                 *     }
                 */
                "application/json": components["schemas"]["ModelTest"];
            };
        };
        responses: {
            /**
             * @description The current settings without credentials.
             *
             *     ```json
             *     {
             *       "allowOwn": true,
             *       "enabled": false,
             *       "exhausted": false,
             *       "effective": "0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef",
             *       "own": {
             *         "id": "0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef",
             *         "protocol": "openai",
             *         "endpoint": "https://model.example.com/v1",
             *         "name": "sample",
             *         "provider": "model.example.com",
             *         "country": "",
             *         "eligible": true,
             *         "hasKey": true
             *       },
             *       "diagnostic": "success"
             *     }
             *     ```
             */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ModelState"];
                };
            };
            default: components["responses"]["Problem"];
        };
    };
    approveModel: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /** @description The effective selection ID you reviewed. */
        requestBody: {
            content: {
                /**
                 * @example {
                 *       "selection": "0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef"
                 *     }
                 */
                "application/json": components["schemas"]["ModelApproval"];
            };
        };
        responses: {
            /**
             * @description The current settings without credentials.
             *
             *     ```json
             *     {
             *       "allowOwn": true,
             *       "enabled": true,
             *       "exhausted": false,
             *       "effective": "0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef",
             *       "own": {
             *         "id": "0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef",
             *         "protocol": "openai",
             *         "endpoint": "https://model.example.com/v1",
             *         "name": "sample",
             *         "provider": "model.example.com",
             *         "country": "",
             *         "eligible": true,
             *         "hasKey": true
             *       }
             *     }
             *     ```
             */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ModelState"];
                };
            };
            default: components["responses"]["Problem"];
        };
    };
    disableModel: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /**
             * @description The current settings without credentials.
             *
             *     ```json
             *     {
             *       "allowOwn": true,
             *       "enabled": false,
             *       "exhausted": false,
             *       "effective": "0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef",
             *       "own": {
             *         "id": "0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef",
             *         "protocol": "openai",
             *         "endpoint": "https://model.example.com/v1",
             *         "name": "sample",
             *         "provider": "model.example.com",
             *         "country": "",
             *         "eligible": true,
             *         "hasKey": true
             *       }
             *     }
             *     ```
             */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ModelState"];
                };
            };
            default: components["responses"]["Problem"];
        };
    };
    getMe: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description The person. */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Me"];
                };
            };
            default: components["responses"]["Problem"];
        };
    };
    updateMe: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /** @description Settings to change. */
        requestBody: {
            content: {
                "application/json": components["schemas"]["MeUpdate"];
            };
        };
        responses: {
            /** @description The person after the change. */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Me"];
                };
            };
            default: components["responses"]["Problem"];
        };
    };
    exportMe: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description The account and settings. The answer is not cached. */
            200: {
                headers: {
                    /** @description Names the file. */
                    "Content-Disposition"?: string;
                    [name: string]: unknown;
                };
                content: {
                    /**
                     * @example {
                     *       "id": "01945c6e-7b3a-7c1e-9d2f-1a2b3c4d5e71",
                     *       "email": "user@example.com",
                     *       "locale": "en-US",
                     *       "time_zone": "Europe/Berlin",
                     *       "sign_in": {
                     *         "password_set": true,
                     *         "totp_enabled": false,
                     *         "passkeys": []
                     *       },
                     *       "identities": [],
                     *       "api_keys": []
                     *     }
                     */
                    "application/json": components["schemas"]["AccountExport"];
                };
            };
            default: components["responses"]["Problem"];
        };
    };
    listMailboxes: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description The mailboxes. */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    /**
                     * @example {
                     *       "items": []
                     *     }
                     */
                    "application/json": components["schemas"]["MailboxList"];
                };
            };
            default: components["responses"]["Problem"];
        };
    };
    createMailbox: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /** @description IMAP connection and credentials. */
        requestBody: {
            content: {
                "application/json": components["schemas"]["MailboxCreate"];
            };
        };
        responses: {
            /** @description The mailbox is connected. */
            201: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Mailbox"];
                };
            };
            default: components["responses"]["Problem"];
        };
    };
    getMailbox: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                /**
                 * @description The mailbox.
                 * @example 01945c6e-7b3a-7c1e-9d2f-1a2b3c4d5e6f
                 */
                mailbox_id: components["parameters"]["MailboxID"];
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description The mailbox. */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Mailbox"];
                };
            };
            default: components["responses"]["Problem"];
        };
    };
    deleteMailbox: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                /**
                 * @description The mailbox.
                 * @example 01945c6e-7b3a-7c1e-9d2f-1a2b3c4d5e6f
                 */
                mailbox_id: components["parameters"]["MailboxID"];
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Removed. */
            204: {
                headers: {
                    [name: string]: unknown;
                };
                content?: never;
            };
            default: components["responses"]["Problem"];
        };
    };
    updateMailbox: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                /**
                 * @description The mailbox.
                 * @example 01945c6e-7b3a-7c1e-9d2f-1a2b3c4d5e6f
                 */
                mailbox_id: components["parameters"]["MailboxID"];
            };
            cookie?: never;
        };
        /** @description Mailbox settings to change. */
        requestBody: {
            content: {
                "application/json": components["schemas"]["MailboxUpdate"];
            };
        };
        responses: {
            /** @description The mailbox after the change. */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Mailbox"];
                };
            };
            default: components["responses"]["Problem"];
        };
    };
    syncMailbox: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                /**
                 * @description The mailbox.
                 * @example 01945c6e-7b3a-7c1e-9d2f-1a2b3c4d5e6f
                 */
                mailbox_id: components["parameters"]["MailboxID"];
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description The mailbox is due. */
            202: {
                headers: {
                    [name: string]: unknown;
                };
                content?: never;
            };
            default: components["responses"]["Problem"];
        };
    };
    latestArchiveSort: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                /**
                 * @description The mailbox.
                 * @example 01945c6e-7b3a-7c1e-9d2f-1a2b3c4d5e6f
                 */
                mailbox_id: components["parameters"]["MailboxID"];
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Latest sort or an empty list. */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ArchiveSort"][];
                };
            };
            default: components["responses"]["Problem"];
        };
    };
    scanArchiveSort: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                /**
                 * @description The mailbox.
                 * @example 01945c6e-7b3a-7c1e-9d2f-1a2b3c4d5e6f
                 */
                mailbox_id: components["parameters"]["MailboxID"];
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description The worker will process the request. */
            202: {
                headers: {
                    [name: string]: unknown;
                };
                content?: never;
            };
            default: components["responses"]["Problem"];
        };
    };
    confirmArchiveSort: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                /**
                 * @description The mailbox.
                 * @example 01945c6e-7b3a-7c1e-9d2f-1a2b3c4d5e6f
                 */
                mailbox_id: components["parameters"]["MailboxID"];
                /** @description The archive sort. */
                sort_id: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description The worker will process the request. */
            202: {
                headers: {
                    [name: string]: unknown;
                };
                content?: never;
            };
            default: components["responses"]["Problem"];
        };
    };
    stopArchiveSort: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                /**
                 * @description The mailbox.
                 * @example 01945c6e-7b3a-7c1e-9d2f-1a2b3c4d5e6f
                 */
                mailbox_id: components["parameters"]["MailboxID"];
                /** @description The archive sort. */
                sort_id: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description The worker will process the request. */
            202: {
                headers: {
                    [name: string]: unknown;
                };
                content?: never;
            };
            default: components["responses"]["Problem"];
        };
    };
    undoArchiveSort: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                /**
                 * @description The mailbox.
                 * @example 01945c6e-7b3a-7c1e-9d2f-1a2b3c4d5e6f
                 */
                mailbox_id: components["parameters"]["MailboxID"];
                /** @description The archive sort. */
                sort_id: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description The worker will process the request. */
            202: {
                headers: {
                    [name: string]: unknown;
                };
                content?: never;
            };
            default: components["responses"]["Problem"];
        };
    };
    previewServices: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                /**
                 * @description The mailbox.
                 * @example 01945c6e-7b3a-7c1e-9d2f-1a2b3c4d5e6f
                 */
                mailbox_id: components["parameters"]["MailboxID"];
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                /**
                 * @example {
                 *       "minimum": 5,
                 *       "limit": 20
                 *     }
                 */
                "application/json": components["schemas"]["ServicePreview"];
            };
        };
        responses: {
            /** @description Services of this mailbox. */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ServicePage"];
                };
            };
            default: components["responses"]["Problem"];
        };
    };
    regroupSenders: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                /**
                 * @description The mailbox.
                 * @example 01945c6e-7b3a-7c1e-9d2f-1a2b3c4d5e6f
                 */
                mailbox_id: components["parameters"]["MailboxID"];
                /** @description Current service of the senders. */
                service_id: string;
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                /**
                 * @example {
                 *       "senders": [
                 *         "updates@example.org"
                 *       ],
                 *       "name": "Updates"
                 *     }
                 */
                "application/json": components["schemas"]["Regroup"];
            };
        };
        responses: {
            /** @description The selected senders changed groups. */
            204: {
                headers: {
                    [name: string]: unknown;
                };
                content?: never;
            };
            default: components["responses"]["Problem"];
        };
    };
    updateService: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                /**
                 * @description The mailbox.
                 * @example 01945c6e-7b3a-7c1e-9d2f-1a2b3c4d5e6f
                 */
                mailbox_id: components["parameters"]["MailboxID"];
                /** @description The service to change. */
                service_id: string;
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                /**
                 * @example {
                 *       "name": "GitHub",
                 *       "kind": "service"
                 *     }
                 */
                "application/json": components["schemas"]["ServiceChange"];
            };
        };
        responses: {
            /** @description Saved. */
            204: {
                headers: {
                    [name: string]: unknown;
                };
                content?: never;
            };
            default: components["responses"]["Problem"];
        };
    };
    listFolders: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                /**
                 * @description The mailbox.
                 * @example 01945c6e-7b3a-7c1e-9d2f-1a2b3c4d5e6f
                 */
                mailbox_id: components["parameters"]["MailboxID"];
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description The folders. */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    /**
                     * @example {
                     *       "move_supported": true,
                     *       "items": [
                     *         {
                     *           "name": "Archive",
                     *           "archive": true,
                     *           "trash": false,
                     *           "drafts": false
                     *         }
                     *       ]
                     *     }
                     */
                    "application/json": components["schemas"]["FolderList"];
                };
            };
            default: components["responses"]["Problem"];
        };
    };
    createFolder: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                /**
                 * @description The mailbox.
                 * @example 01945c6e-7b3a-7c1e-9d2f-1a2b3c4d5e6f
                 */
                mailbox_id: components["parameters"]["MailboxID"];
            };
            cookie?: never;
        };
        /** @description Name of the new folder. */
        requestBody: {
            content: {
                "application/json": components["schemas"]["FolderCreate"];
            };
        };
        responses: {
            /** @description The folder is there. */
            201: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Folder"];
                };
            };
            default: components["responses"]["Problem"];
        };
    };
    getScan: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                /**
                 * @description The mailbox.
                 * @example 01945c6e-7b3a-7c1e-9d2f-1a2b3c4d5e6f
                 */
                mailbox_id: components["parameters"]["MailboxID"];
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description The scans. */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["MailboxScan"];
                };
            };
            default: components["responses"]["Problem"];
        };
    };
    startScan: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                /**
                 * @description The mailbox.
                 * @example 01945c6e-7b3a-7c1e-9d2f-1a2b3c4d5e6f
                 */
                mailbox_id: components["parameters"]["MailboxID"];
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description The scan. */
            202: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Scan"];
                };
            };
            default: components["responses"]["Problem"];
        };
    };
    stopScan: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                /**
                 * @description The mailbox.
                 * @example 01945c6e-7b3a-7c1e-9d2f-1a2b3c4d5e6f
                 */
                mailbox_id: components["parameters"]["MailboxID"];
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description No scan runs. */
            204: {
                headers: {
                    [name: string]: unknown;
                };
                content?: never;
            };
            default: components["responses"]["Problem"];
        };
    };
    listSenders: {
        parameters: {
            query?: {
                /**
                 * @description The most senders of one answer.
                 * @example 50
                 */
                limit?: number;
                /**
                 * @description The next_cursor of the answer before.
                 * @example MTIsMDE5NDVjNmUtN2IzYS03YzFlLTlkMmYtMWEyYjNjNGQ1ZTcy
                 */
                cursor?: string;
            };
            header?: never;
            path: {
                /**
                 * @description The mailbox.
                 * @example 01945c6e-7b3a-7c1e-9d2f-1a2b3c4d5e6f
                 */
                mailbox_id: components["parameters"]["MailboxID"];
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description A page of senders. */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    /**
                     * @example {
                     *       "items": []
                     *     }
                     */
                    "application/json": components["schemas"]["SenderPage"];
                };
            };
            default: components["responses"]["Problem"];
        };
    };
    saveSenderFolders: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                /**
                 * @description The mailbox.
                 * @example 01945c6e-7b3a-7c1e-9d2f-1a2b3c4d5e6f
                 */
                mailbox_id: components["parameters"]["MailboxID"];
            };
            cookie?: never;
        };
        /** @description Sender IDs and their Done destinations. */
        requestBody: {
            content: {
                "application/json": components["schemas"]["SenderFolder"][];
            };
        };
        responses: {
            /** @description Choices saved. */
            204: {
                headers: {
                    [name: string]: unknown;
                };
                content?: never;
            };
            default: components["responses"]["Problem"];
        };
    };
    getUnsubscribe: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                /**
                 * @description The id of a sender of the list.
                 * @example 01945c6e-7b3a-7c1e-9d2f-1a2b3c4d5e72
                 */
                sender_id: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description The addresses the mail names. */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Unsubscribe"];
                };
            };
            default: components["responses"]["Problem"];
        };
    };
    listCleanups: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                /**
                 * @description The mailbox.
                 * @example 01945c6e-7b3a-7c1e-9d2f-1a2b3c4d5e6f
                 */
                mailbox_id: components["parameters"]["MailboxID"];
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description The cleanups. */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    /**
                     * @example {
                     *       "items": []
                     *     }
                     */
                    "application/json": components["schemas"]["CleanupList"];
                };
            };
            default: components["responses"]["Problem"];
        };
    };
    createCleanup: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                /**
                 * @description The mailbox.
                 * @example 01945c6e-7b3a-7c1e-9d2f-1a2b3c4d5e6f
                 */
                mailbox_id: components["parameters"]["MailboxID"];
            };
            cookie?: never;
        };
        /** @description Action and sender or date filter to count. */
        requestBody: {
            content: {
                "application/json": components["schemas"]["CleanupCreate"];
            };
        };
        responses: {
            /** @description The preview. */
            201: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    /**
                     * @example {
                     *       "id": "01945c6e-7b3a-7c1e-9d2f-1a2b3c4d5e71",
                     *       "kind": "mark_read",
                     *       "older_than": "2026-09-01",
                     *       "state": "preview",
                     *       "total_count": 2,
                     *       "processed_count": 0,
                     *       "skipped_count": 0,
                     *       "created_at": "2026-12-25T08:00:00Z"
                     *     }
                     */
                    "application/json": components["schemas"]["Cleanup"];
                };
            };
            default: components["responses"]["Problem"];
        };
    };
    confirmCleanup: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                /**
                 * @description The cleanup.
                 * @example 01945c6e-7b3a-7c1e-9d2f-1a2b3c4d5e73
                 */
                cleanup_id: components["parameters"]["CleanupID"];
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description The cleanup. */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    /**
                     * @example {
                     *       "id": "01945c6e-7b3a-7c1e-9d2f-1a2b3c4d5e71",
                     *       "kind": "mark_read",
                     *       "older_than": "2026-09-01",
                     *       "state": "running",
                     *       "total_count": 2,
                     *       "processed_count": 0,
                     *       "skipped_count": 0,
                     *       "created_at": "2026-12-25T08:00:00Z"
                     *     }
                     */
                    "application/json": components["schemas"]["Cleanup"];
                };
            };
            default: components["responses"]["Problem"];
        };
    };
    undoCleanup: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                /**
                 * @description The cleanup.
                 * @example 01945c6e-7b3a-7c1e-9d2f-1a2b3c4d5e73
                 */
                cleanup_id: components["parameters"]["CleanupID"];
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description The undo is queued. */
            202: {
                headers: {
                    [name: string]: unknown;
                };
                content?: never;
            };
            default: components["responses"]["Problem"];
        };
    };
    stopCleanup: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                /**
                 * @description The cleanup.
                 * @example 01945c6e-7b3a-7c1e-9d2f-1a2b3c4d5e73
                 */
                cleanup_id: components["parameters"]["CleanupID"];
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description The cleanup. */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    /**
                     * @example {
                     *       "id": "01945c6e-7b3a-7c1e-9d2f-1a2b3c4d5e71",
                     *       "kind": "mark_read",
                     *       "older_than": "2026-09-01",
                     *       "state": "stopped",
                     *       "total_count": 2,
                     *       "processed_count": 0,
                     *       "skipped_count": 0,
                     *       "created_at": "2026-12-25T08:00:00Z"
                     *     }
                     */
                    "application/json": components["schemas"]["Cleanup"];
                };
            };
            default: components["responses"]["Problem"];
        };
    };
    getDay: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                /**
                 * @description The day.
                 * @example 2026-12-25
                 */
                date: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description The day. */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    /**
                     * @example {
                     *       "date": "2026-12-25",
                     *       "counts": {
                     *         "needs_you": 0,
                     *         "info": 0,
                     *         "newsletter": 0,
                     *         "automated": 0,
                     *         "not_summarized": 0
                     *       },
                     *       "lists": [],
                     *       "mailboxes": [],
                     *       "automatic": []
                     *     }
                     */
                    "application/json": components["schemas"]["Day"];
                };
            };
            default: components["responses"]["Problem"];
        };
    };
    listMessages: {
        parameters: {
            query: {
                /**
                 * @description The day.
                 * @example 2026-12-25
                 */
                date: string;
                /** @description A group of the day. */
                category?: components["schemas"]["Group"];
                /**
                 * @description The List-Id of a list.
                 * @example project.example.github.com
                 */
                list_id?: string;
                /**
                 * @description Only mail that this rule changed, or tries to change, without a click. deleted stands for the rules that are deleted.
                 * @example 01945c6e-7b3a-7c1e-9d2f-1a2b3c4d5e72
                 */
                automatic_by?: string;
                /**
                 * @description Only this mailbox.
                 * @example 01945c6e-7b3a-7c1e-9d2f-1a2b3c4d5e6f
                 */
                mailbox_id?: string;
                /**
                 * @description The most messages of one answer.
                 * @example 50
                 */
                limit?: number;
                /**
                 * @description The next_cursor of the answer before.
                 * @example MTc5ODE5MjgwMDAwMDAwMCww
                 */
                cursor?: string;
            };
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description A page of messages. */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    /**
                     * @example {
                     *       "items": []
                     *     }
                     */
                    "application/json": components["schemas"]["MessagePage"];
                };
            };
            default: components["responses"]["Problem"];
        };
    };
    getMessage: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                /**
                 * @description The message.
                 * @example 01945c6e-7b3a-7c1e-9d2f-1a2b3c4d5e70
                 */
                message_id: components["parameters"]["MessageID"];
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description The message. */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Message"];
                };
            };
            default: components["responses"]["Problem"];
        };
    };
    getMessageContent: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                /**
                 * @description The message.
                 * @example 01945c6e-7b3a-7c1e-9d2f-1a2b3c4d5e70
                 */
                message_id: components["parameters"]["MessageID"];
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description The text. */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Content"];
                };
            };
            default: components["responses"]["Problem"];
        };
    };
    retrySummary: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                /**
                 * @description The message.
                 * @example 01945c6e-7b3a-7c1e-9d2f-1a2b3c4d5e70
                 */
                message_id: components["parameters"]["MessageID"];
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description The summary is pending. */
            202: {
                headers: {
                    [name: string]: unknown;
                };
                content?: never;
            };
            default: components["responses"]["Problem"];
        };
    };
    proposeReply: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                /**
                 * @description The message.
                 * @example 01945c6e-7b3a-7c1e-9d2f-1a2b3c4d5e70
                 */
                message_id: components["parameters"]["MessageID"];
            };
            cookie?: never;
        };
        /** @description Optional instructions for the reply. */
        requestBody: {
            content: {
                "application/json": components["schemas"]["ReplyProposalCreate"];
            };
        };
        responses: {
            /** @description The proposal. */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ReplyProposal"];
                };
            };
            default: components["responses"]["Problem"];
        };
    };
    createDraft: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                /**
                 * @description The message.
                 * @example 01945c6e-7b3a-7c1e-9d2f-1a2b3c4d5e70
                 */
                message_id: components["parameters"]["MessageID"];
            };
            cookie?: never;
        };
        /** @description The reviewed text to save. */
        requestBody: {
            content: {
                "application/json": components["schemas"]["DraftCreate"];
            };
        };
        responses: {
            /** @description The draft is in the folder. */
            201: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Draft"];
                };
            };
            default: components["responses"]["Problem"];
        };
    };
    createAction: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                /**
                 * @description The message.
                 * @example 01945c6e-7b3a-7c1e-9d2f-1a2b3c4d5e70
                 */
                message_id: components["parameters"]["MessageID"];
            };
            cookie?: never;
        };
        /** @description Action for this message. */
        requestBody: {
            content: {
                "application/json": components["schemas"]["ActionCreate"];
            };
        };
        responses: {
            /** @description The action is confirmed. */
            201: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Action"];
                };
            };
            default: components["responses"]["Problem"];
        };
    };
    createActions: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /** @description Message IDs and the action to apply. */
        requestBody: {
            content: {
                "application/json": components["schemas"]["ActionsCreate"];
            };
        };
        responses: {
            /** @description One result per message. */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    /**
                     * @example {
                     *       "items": [
                     *         {
                     *           "id": "01945c6e-7b3a-7c1e-9d2f-1a2b3c4d5e71",
                     *           "result": "confirmed"
                     *         }
                     *       ]
                     *     }
                     */
                    "application/json": components["schemas"]["ResultList"];
                };
            };
            default: components["responses"]["Problem"];
        };
    };
    confirmActions: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /** @description Proposal IDs to confirm. */
        requestBody: {
            content: {
                "application/json": components["schemas"]["ActionIDs"];
            };
        };
        responses: {
            /** @description One result per id. */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    /**
                     * @example {
                     *       "items": [
                     *         {
                     *           "id": "01945c6e-7b3a-7c1e-9d2f-1a2b3c4d5e71",
                     *           "result": "confirmed"
                     *         }
                     *       ]
                     *     }
                     */
                    "application/json": components["schemas"]["ResultList"];
                };
            };
            default: components["responses"]["Problem"];
        };
    };
    dismissActions: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /** @description Proposal IDs to dismiss. */
        requestBody: {
            content: {
                "application/json": components["schemas"]["ActionIDs"];
            };
        };
        responses: {
            /** @description One result per id. */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    /**
                     * @example {
                     *       "items": [
                     *         {
                     *           "id": "01945c6e-7b3a-7c1e-9d2f-1a2b3c4d5e71",
                     *           "result": "dismissed"
                     *         }
                     *       ]
                     *     }
                     */
                    "application/json": components["schemas"]["ResultList"];
                };
            };
            default: components["responses"]["Problem"];
        };
    };
    undoActions: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /** @description Completed action IDs to undo. */
        requestBody: {
            content: {
                "application/json": components["schemas"]["ActionIDs"];
            };
        };
        responses: {
            /** @description One result per id. */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    /**
                     * @example {
                     *       "items": [
                     *         {
                     *           "id": "01945c6e-7b3a-7c1e-9d2f-1a2b3c4d5e71",
                     *           "result": "undo_requested"
                     *         }
                     *       ]
                     *     }
                     */
                    "application/json": components["schemas"]["ResultList"];
                };
            };
            default: components["responses"]["Problem"];
        };
    };
    listDoneFolders: {
        parameters: {
            query?: {
                /**
                 * @description The most entries of one answer.
                 * @example 50
                 */
                limit?: number;
                /**
                 * @description The next_cursor of the answer before.
                 * @example MDE5NDVjNmUtN2IzYS03YzFlLTlkMmYtMWEyYjNjNGQ1ZTc1
                 */
                cursor?: string;
            };
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description A page of remembered folders. */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    /**
                     * @example {
                     *       "items": []
                     *     }
                     */
                    "application/json": components["schemas"]["DoneFolderPage"];
                };
            };
            default: components["responses"]["Problem"];
        };
    };
    getDoneFolder: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                /**
                 * @description The remembered folder.
                 * @example 01945c6e-7b3a-7c1e-9d2f-1a2b3c4d5e75
                 */
                done_folder_id: components["parameters"]["DoneFolderID"];
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description The remembered folder. */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["DoneFolder"];
                };
            };
            default: components["responses"]["Problem"];
        };
    };
    deleteDoneFolder: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                /**
                 * @description The remembered folder.
                 * @example 01945c6e-7b3a-7c1e-9d2f-1a2b3c4d5e75
                 */
                done_folder_id: components["parameters"]["DoneFolderID"];
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Deleted. */
            204: {
                headers: {
                    [name: string]: unknown;
                };
                content?: never;
            };
            default: components["responses"]["Problem"];
        };
    };
    updateDoneFolder: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                /**
                 * @description The remembered folder.
                 * @example 01945c6e-7b3a-7c1e-9d2f-1a2b3c4d5e75
                 */
                done_folder_id: components["parameters"]["DoneFolderID"];
            };
            cookie?: never;
        };
        /** @description The new folder, the new state or both. */
        requestBody: {
            content: {
                /**
                 * @example {
                 *       "enabled": false
                 *     }
                 */
                "application/json": components["schemas"]["DoneFolderUpdate"];
            };
        };
        responses: {
            /** @description The remembered folder after the change. */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["DoneFolder"];
                };
            };
            default: components["responses"]["Problem"];
        };
    };
    convertDoneFolder: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                /**
                 * @description The remembered folder.
                 * @example 01945c6e-7b3a-7c1e-9d2f-1a2b3c4d5e75
                 */
                done_folder_id: components["parameters"]["DoneFolderID"];
            };
            cookie?: never;
        };
        /** @description Folder and the entry that may change. */
        requestBody: {
            content: {
                /**
                 * @example {
                 *       "folder": "Archive/Invoices"
                 *     }
                 */
                "application/json": components["schemas"]["Conversion"];
            };
        };
        responses: {
            /** @description The entry that holds the folder now. */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    /**
                     * @example {
                     *       "kind": "rule",
                     *       "id": "01945c6e-7b3a-7c1e-9d2f-1a2b3c4d5e72"
                     *     }
                     */
                    "application/json": components["schemas"]["SavedEntry"];
                };
            };
            default: components["responses"]["Problem"];
        };
    };
    listRules: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description The rules. */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    /**
                     * @example {
                     *       "items": []
                     *     }
                     */
                    "application/json": components["schemas"]["RuleList"];
                };
            };
            default: components["responses"]["Problem"];
        };
    };
    createRule: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /** @description Conditions, result and position of the new rule. */
        requestBody: {
            content: {
                /**
                 * @example {
                 *       "sender": "news@example.com",
                 *       "category": "newsletter",
                 *       "action": "archive",
                 *       "place": "last"
                 *     }
                 */
                "application/json": components["schemas"]["RuleCreate"];
            };
        };
        responses: {
            /** @description The rule. */
            201: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    /**
                     * @example {
                     *       "id": "01945c6e-7b3a-7c1e-9d2f-1a2b3c4d5e71",
                     *       "sender": "news@example.com",
                     *       "category": "newsletter",
                     *       "action": "archive",
                     *       "automatic": false
                     *     }
                     */
                    "application/json": components["schemas"]["Rule"];
                };
            };
            default: components["responses"]["Problem"];
        };
    };
    previewRule: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /** @description Rule and position to evaluate without saving. */
        requestBody: {
            content: {
                /**
                 * @example {
                 *       "sender": "news@example.com",
                 *       "category": "newsletter",
                 *       "action": "archive",
                 *       "place": "last"
                 *     }
                 */
                "application/json": components["schemas"]["RulePreviewRequest"];
            };
        };
        responses: {
            /** @description The numbers and the newest matches. */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    /**
                     * @example {
                     *       "matches": 0,
                     *       "decided_earlier": 0,
                     *       "sample": []
                     *     }
                     */
                    "application/json": components["schemas"]["RulePreview"];
                };
            };
            default: components["responses"]["Problem"];
        };
    };
    updateRule: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                /**
                 * @description The rule.
                 * @example 01945c6e-7b3a-7c1e-9d2f-1a2b3c4d5e72
                 */
                rule_id: components["parameters"]["RuleID"];
            };
            cookie?: never;
        };
        /** @description Replacement conditions and result. */
        requestBody: {
            content: {
                "application/json": components["schemas"]["RuleInput"];
            };
        };
        responses: {
            /** @description The rule after the change. */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    /**
                     * @example {
                     *       "id": "01945c6e-7b3a-7c1e-9d2f-1a2b3c4d5e71",
                     *       "sender": "news@example.com",
                     *       "category": "newsletter",
                     *       "action": "archive",
                     *       "automatic": false
                     *     }
                     */
                    "application/json": components["schemas"]["Rule"];
                };
            };
            default: components["responses"]["Problem"];
        };
    };
    deleteRule: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                /**
                 * @description The rule.
                 * @example 01945c6e-7b3a-7c1e-9d2f-1a2b3c4d5e72
                 */
                rule_id: components["parameters"]["RuleID"];
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Deleted. */
            204: {
                headers: {
                    [name: string]: unknown;
                };
                content?: never;
            };
            default: components["responses"]["Problem"];
        };
    };
    moveRule: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                /**
                 * @description The rule.
                 * @example 01945c6e-7b3a-7c1e-9d2f-1a2b3c4d5e72
                 */
                rule_id: components["parameters"]["RuleID"];
            };
            cookie?: never;
        };
        /** @description New position in the rule list. */
        requestBody: {
            content: {
                "application/json": components["schemas"]["RuleMove"];
            };
        };
        responses: {
            /** @description The rules in their new order. */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    /**
                     * @example {
                     *       "items": [
                     *         {
                     *           "id": "01945c6e-7b3a-7c1e-9d2f-1a2b3c4d5e72",
                     *           "subject": "News",
                     *           "category": "needs_you",
                     *           "action": "keep",
                     *           "automatic": false
                     *         },
                     *         {
                     *           "id": "01945c6e-7b3a-7c1e-9d2f-1a2b3c4d5e71",
                     *           "sender": "news@example.com",
                     *           "category": "newsletter",
                     *           "action": "archive",
                     *           "automatic": false
                     *         }
                     *       ]
                     *     }
                     */
                    "application/json": components["schemas"]["RuleList"];
                };
            };
            default: components["responses"]["Problem"];
        };
    };
    convertRule: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                /**
                 * @description The rule.
                 * @example 01945c6e-7b3a-7c1e-9d2f-1a2b3c4d5e72
                 */
                rule_id: components["parameters"]["RuleID"];
            };
            cookie?: never;
        };
        /** @description Folder and the entry that may change. */
        requestBody: {
            content: {
                /**
                 * @example {
                 *       "folder": "Archive/Invoices"
                 *     }
                 */
                "application/json": components["schemas"]["Conversion"];
            };
        };
        responses: {
            /** @description The entry that holds the folder now. */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    /**
                     * @example {
                     *       "kind": "done_folder",
                     *       "id": "01945c6e-7b3a-7c1e-9d2f-1a2b3c4d5e75"
                     *     }
                     */
                    "application/json": components["schemas"]["SavedEntry"];
                };
            };
            default: components["responses"]["Problem"];
        };
    };
    previewRuleSwitch: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                /**
                 * @description The rule.
                 * @example 01945c6e-7b3a-7c1e-9d2f-1a2b3c4d5e72
                 */
                rule_id: components["parameters"]["RuleID"];
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description The number and the newest mails. */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    /**
                     * @example {
                     *       "matches": 0,
                     *       "items": []
                     *     }
                     */
                    "application/json": components["schemas"]["RuleEffect"];
                };
            };
            default: components["responses"]["Problem"];
        };
    };
    switchRuleOn: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                /**
                 * @description The rule.
                 * @example 01945c6e-7b3a-7c1e-9d2f-1a2b3c4d5e72
                 */
                rule_id: components["parameters"]["RuleID"];
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description The rule. */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    /**
                     * @example {
                     *       "id": "01945c6e-7b3a-7c1e-9d2f-1a2b3c4d5e71",
                     *       "sender": "news@example.com",
                     *       "category": "newsletter",
                     *       "action": "archive",
                     *       "automatic": true
                     *     }
                     */
                    "application/json": components["schemas"]["Rule"];
                };
            };
            default: components["responses"]["Problem"];
        };
    };
    switchRuleOff: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                /**
                 * @description The rule.
                 * @example 01945c6e-7b3a-7c1e-9d2f-1a2b3c4d5e72
                 */
                rule_id: components["parameters"]["RuleID"];
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description The rule. */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    /**
                     * @example {
                     *       "id": "01945c6e-7b3a-7c1e-9d2f-1a2b3c4d5e71",
                     *       "sender": "news@example.com",
                     *       "category": "newsletter",
                     *       "action": "archive",
                     *       "automatic": false
                     *     }
                     */
                    "application/json": components["schemas"]["Rule"];
                };
            };
            default: components["responses"]["Problem"];
        };
    };
    continueRule: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                /**
                 * @description The rule.
                 * @example 01945c6e-7b3a-7c1e-9d2f-1a2b3c4d5e72
                 */
                rule_id: components["parameters"]["RuleID"];
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description The rule. */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    /**
                     * @example {
                     *       "id": "01945c6e-7b3a-7c1e-9d2f-1a2b3c4d5e71",
                     *       "sender": "news@example.com",
                     *       "category": "newsletter",
                     *       "action": "archive",
                     *       "automatic": true
                     *     }
                     */
                    "application/json": components["schemas"]["Rule"];
                };
            };
            default: components["responses"]["Problem"];
        };
    };
    createRuleRun: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                /**
                 * @description The rule.
                 * @example 01945c6e-7b3a-7c1e-9d2f-1a2b3c4d5e72
                 */
                rule_id: components["parameters"]["RuleID"];
            };
            cookie?: never;
        };
        /** @description Mailbox to count. */
        requestBody: {
            content: {
                "application/json": components["schemas"]["RuleRunCreate"];
            };
        };
        responses: {
            /** @description The run, which counts. */
            201: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["RuleRun"];
                };
            };
            default: components["responses"]["Problem"];
        };
    };
    listRuleRuns: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description The runs. */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    /**
                     * @example {
                     *       "items": []
                     *     }
                     */
                    "application/json": components["schemas"]["RuleRunList"];
                };
            };
            default: components["responses"]["Problem"];
        };
    };
    getRuleRunSample: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                /**
                 * @description The run of a rule.
                 * @example 01945c6e-7b3a-7c1e-9d2f-1a2b3c4d5e74
                 */
                run_id: components["parameters"]["RunID"];
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description The mails. */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    /**
                     * @example {
                     *       "items": []
                     *     }
                     */
                    "application/json": components["schemas"]["RuleRunSample"];
                };
            };
            default: components["responses"]["Problem"];
        };
    };
    confirmRuleRun: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                /**
                 * @description The run of a rule.
                 * @example 01945c6e-7b3a-7c1e-9d2f-1a2b3c4d5e74
                 */
                run_id: components["parameters"]["RunID"];
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description The run. */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["RuleRun"];
                };
            };
            default: components["responses"]["Problem"];
        };
    };
    stopRuleRun: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                /**
                 * @description The run of a rule.
                 * @example 01945c6e-7b3a-7c1e-9d2f-1a2b3c4d5e74
                 */
                run_id: components["parameters"]["RunID"];
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description The run. */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["RuleRun"];
                };
            };
            default: components["responses"]["Problem"];
        };
    };
    undoRuleRun: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                /**
                 * @description The run of a rule.
                 * @example 01945c6e-7b3a-7c1e-9d2f-1a2b3c4d5e74
                 */
                run_id: components["parameters"]["RunID"];
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description The run. */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["RuleRun"];
                };
            };
            default: components["responses"]["Problem"];
        };
    };
    listRuleSuggestions: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description The suggestions, the newest decision first. */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    /**
                     * @example {
                     *       "items": []
                     *     }
                     */
                    "application/json": components["schemas"]["RuleSuggestionList"];
                };
            };
            default: components["responses"]["Problem"];
        };
    };
    dismissRuleSuggestion: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                /**
                 * @description The id of the suggestion.
                 * @example 9f86d081884c7d659a2feaa0c55ad015a3bf4f1b2b0b822cd15d6c15b0f00a08
                 */
                suggestion_id: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description The rule is not suggested again. */
            204: {
                headers: {
                    [name: string]: unknown;
                };
                content?: never;
            };
            default: components["responses"]["Problem"];
        };
    };
    listPushSubscriptions: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description The browsers, the oldest first. */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    /**
                     * @example {
                     *       "items": []
                     *     }
                     */
                    "application/json": components["schemas"]["PushSubscriptionList"];
                };
            };
            default: components["responses"]["Problem"];
        };
    };
    createPushSubscription: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /** @description Browser subscription and device label. */
        requestBody: {
            content: {
                "application/json": components["schemas"]["PushSubscriptionCreate"];
            };
        };
        responses: {
            /** @description The entry of the browser. */
            201: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["PushSubscription"];
                };
            };
            default: components["responses"]["Problem"];
        };
    };
    deletePushSubscription: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                /**
                 * @description The id of the entry.
                 * @example 01945c6e-7b3a-7c1e-9d2f-1a2b3c4d5e73
                 */
                subscription_id: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Deleted. */
            204: {
                headers: {
                    [name: string]: unknown;
                };
                content?: never;
            };
            default: components["responses"]["Problem"];
        };
    };
    streamEvents: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description The stream. */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "text/event-stream": string;
                };
            };
            default: components["responses"]["Problem"];
        };
    };
}
