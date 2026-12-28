// SPDX-License-Identifier: Elastic-2.0

import messages from '../../i18n/locales/en-US.json'

export default defineEventHandler((event) => languageStartPage(event, messages.app.name, '/'))
