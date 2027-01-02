// SPDX-License-Identifier: Elastic-2.0

import type { DoneFolder, RuleInput } from '@inbox-agent/api-client'

/** Short names for rules and remembered folders. Their values come from mails, so they are text. */
export function useRuleWords() {
  const { t } = useI18n()

  const key = (kind: DoneFolder['key_kind'], value: string) =>
    kind === 'list' ? t('rules.name.list', { value }) : value

  function part(name: ConditionName, value: string): string {
    if (name === 'sender') return value
    if (name === 'list_id') return key('list', value)
    if (name === 'recipient') return t('rules.name.recipient', { value })
    if (name === 'subject') return t('rules.name.subject', { value })
    if (name === 'github_kind') return t(`rules.kind.${value}`)
    if (name === 'github_reason') {
      return value.toLowerCase() === 'subscribed'
        ? t('rules.name.subscribed')
        : t('rules.name.reason', { value })
    }
    return value
  }

  /** The conditions of a rule as one line, for example `GitHub acme/site, Release`. */
  function name(rule: RuleInput): string {
    const parts = ruleConditions(rule)
      .filter((condition) => !condition.name.startsWith('github_'))
      .map((condition) => part(condition.name, condition.value))
    const github = ruleConditions(rule).filter((condition) => condition.name.startsWith('github_'))
    if (github.length > 0) {
      const repository = [rule.github_owner, rule.github_repository].filter(Boolean).join('/')
      parts.push(['GitHub', repository].filter(Boolean).join(' '))
      for (const condition of github) {
        if (condition.name === 'github_kind' || condition.name === 'github_reason')
          parts.push(part(condition.name, condition.value))
      }
    }
    return parts.join(', ')
  }

  /** What a rule does with a mail. */
  function effect(rule: RuleInput): string {
    const action =
      rule.action === 'move'
        ? t('rules.name.into', { folder: rule.target_folder ?? '' })
        : t(`rules.action.${rule.action}`)
    if (rule.notify) return t('rules.name.notify', { action })
    return rule.also_mark_read ? t('message.alsoMarkRead', { action }) : action
  }

  return { key, name, effect }
}
