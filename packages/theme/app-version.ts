// SPDX-License-Identifier: Elastic-2.0

// Only publishing supplies a release. The UI adds the visible v and the site supplies the language.
export function appVersion(release = '') {
  const value = release.trim().replace(/^v/, '')
  return {
    value,
    releaseNotesUrl: value ? `https://github.com/ostendorf-cloud/inbox-agent/releases/tag/v${value}` : '',
  }
}
