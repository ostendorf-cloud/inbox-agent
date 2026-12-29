{{/* SPDX-License-Identifier: Elastic-2.0 */}}

{{- define "inbox-agent.name" -}}
{{- default .Chart.Name .Values.nameOverride | trunc 63 | trimSuffix "-" }}
{{- end }}

{{- define "inbox-agent.fullname" -}}
{{- if .Values.fullnameOverride }}
{{- .Values.fullnameOverride | trunc 63 | trimSuffix "-" }}
{{- else }}
{{- $name := default .Chart.Name .Values.nameOverride }}
{{- if contains $name .Release.Name }}
{{- .Release.Name | trunc 63 | trimSuffix "-" }}
{{- else }}
{{- printf "%s-%s" .Release.Name $name | trunc 63 | trimSuffix "-" }}
{{- end }}
{{- end }}
{{- end }}

{{- define "inbox-agent.chart" -}}
{{- printf "%s-%s" .Chart.Name .Chart.Version | replace "+" "_" | trunc 63 | trimSuffix "-" }}
{{- end }}

{{/* The name of the resources of a component, at most 63 characters. Argument: dict "root" . "component" "api" */}}
{{- define "inbox-agent.componentName" -}}
{{- printf "%s-%s" (include "inbox-agent.fullname" .root | trunc (sub 62 (len .component) | int) | trimSuffix "-") .component }}
{{- end }}

{{/* Selector labels. Argument: dict "root" . "component" "api" */}}
{{- define "inbox-agent.selectorLabels" -}}
app.kubernetes.io/name: {{ include "inbox-agent.name" .root }}
app.kubernetes.io/instance: {{ .root.Release.Name | quote }}
app.kubernetes.io/component: {{ .component }}
{{- end }}

{{/* The labels the chart sets itself. Argument: dict "root" . "component" "api" */}}
{{- define "inbox-agent.chartLabels" -}}
helm.sh/chart: {{ include "inbox-agent.chart" .root }}
{{ include "inbox-agent.selectorLabels" . }}
app.kubernetes.io/version: {{ .root.Chart.AppVersion | quote }}
app.kubernetes.io/managed-by: {{ .root.Release.Service }}
{{- end }}

{{/* Merges maps, a later one wins. Argument: a list of maps. Sprig's `merge` would replace an empty value. */}}
{{- define "inbox-agent.mergeMaps" -}}
{{- $merged := dict }}
{{- range . }}{{ range $key, $value := . }}{{ $_ := set $merged $key $value }}{{ end }}{{ end }}
{{- with $merged }}{{ toYaml . }}{{ end }}
{{- end }}

{{/*
All labels: `additionalLabels`, then the ones of the pod, then the ones of the chart, which win.
Argument: dict "root" . "component" "api", for a pod also "extra" with the pod labels.
*/}}
{{- define "inbox-agent.labels" -}}
{{- include "inbox-agent.mergeMaps" (list .root.Values.additionalLabels .extra (include "inbox-agent.chartLabels" . | fromYaml)) }}
{{- end }}

{{/*
All annotations: `additionalAnnotations`, then the ones of the pod or resource, which win. Empty without any.
Argument: dict "root" ., with "extra" for the annotations of the pod or resource.
*/}}
{{- define "inbox-agent.annotations" -}}
{{- include "inbox-agent.mergeMaps" (list .root.Values.additionalAnnotations .extra) }}
{{- end }}

{{/* The image reference. Argument: dict "root" . "values" the values of the component */}}
{{- define "inbox-agent.image" -}}
{{- if .values.imageDigest -}}
{{ .values.imageRepository }}@{{ .values.imageDigest }}
{{- else -}}
{{ .values.imageRepository }}:{{ default .root.Chart.AppVersion .values.imageTag }}
{{- end -}}
{{- end }}

{{/* The name of the ServiceAccount. Argument: dict "root" . "component" "api" "values" .Values.api */}}
{{- define "inbox-agent.serviceAccountName" -}}
{{- if .values.serviceAccountCreate -}}
{{- default (include "inbox-agent.componentName" .) .values.serviceAccountName }}
{{- else -}}
{{- default "default" .values.serviceAccountName }}
{{- end -}}
{{- end }}

{{/*
The security context of a pod. With `hardeningEnabled` the fixed hardened context, else the value `podSecurityContext`.
The result is empty when that value is empty. Argument: the values of the component.
*/}}
{{- define "inbox-agent.podSecurityContext" -}}
{{- if .hardeningEnabled -}}
fsGroup: 65532
runAsGroup: 65532
runAsNonRoot: true
runAsUser: 65532
seccompProfile:
  type: RuntimeDefault
{{- else if .podSecurityContext -}}
{{ toYaml .podSecurityContext }}
{{- end -}}
{{- end }}

{{/* The same for a container, from the value `securityContext`. */}}
{{- define "inbox-agent.securityContext" -}}
{{- if .hardeningEnabled -}}
allowPrivilegeEscalation: false
capabilities:
  drop:
  - ALL
readOnlyRootFilesystem: true
{{- else if .securityContext -}}
{{ toYaml .securityContext }}
{{- end -}}
{{- end }}

{{/* Where a pod runs. Argument: the values of the component. */}}
{{- define "inbox-agent.scheduling" -}}
{{- with .nodeSelector }}
nodeSelector:
  {{- toYaml . | nindent 2 }}
{{- end }}
{{- with .affinity }}
affinity:
  {{- toYaml . | nindent 2 }}
{{- end }}
{{- with .tolerations }}
tolerations:
  {{- toYaml . | nindent 2 }}
{{- end }}
{{- with .topologySpreadConstraints }}
topologySpreadConstraints:
  {{- toYaml . | nindent 2 }}
{{- end }}
{{- with .priorityClassName }}
priorityClassName: {{ . | quote }}
{{- end }}
{{- end }}

{{- /* Until chart 0.5 the API had an address of its own. An old value must not look as if it still works. */}}
{{- define "inbox-agent.removedValues" -}}
{{- if or .Values.api.ingressEnabled .Values.api.httpRouteEnabled -}}
{{- fail "remove api.ingressEnabled and api.httpRouteEnabled: the Ingress or HTTPRoute of the app sends /v1 and /auth to the API" -}}
{{- end -}}
{{- $app := .Values.appUrl | default (printf "https://%s" .Values.app.ingressHost) -}}
{{- if and .Values.publicUrl (ne (trimSuffix "/" .Values.publicUrl) (trimSuffix "/" $app)) -}}
{{- fail "remove publicUrl: the API answers on the address of the web app, below /v1 and /auth" -}}
{{- end -}}
{{- end }}

{{- define "inbox-agent.appUrl" -}}
{{- include "inbox-agent.removedValues" . -}}
{{- if .Values.appUrl -}}
{{- .Values.appUrl -}}
{{- else -}}
https://{{ required "set appUrl or app.ingressHost" .Values.app.ingressHost }}
{{- end -}}
{{- end }}

{{/* The port of an address: the explicit one, else 443 for https and 80 for http. Argument: the address. */}}
{{- define "inbox-agent.urlPort" -}}
{{- $url := urlParse . -}}
{{- $port := regexFind ":[0-9]+$" $url.host | trimPrefix ":" -}}
{{- if $port }}{{ $port }}{{ else if eq $url.scheme "https" }}443{{ else }}80{{ end }}
{{- end }}

{{/* Name resolution, the first egress rule of the API and the migration. */}}
{{- define "inbox-agent.egressDns" -}}
- ports:
    - port: 53
      protocol: UDP
    - port: 53
      protocol: TCP
{{- end }}

{{/* PostgreSQL, for the API and the migration. */}}
{{- define "inbox-agent.egressDatabase" -}}
- ports:
    - port: {{ .Values.networkPolicyDatabasePort }}
      protocol: TCP
  {{- with .Values.networkPolicyDatabaseTo }}
  to:
    {{- toYaml . | nindent 4 }}
  {{- end }}
{{- end }}

{{/* The public address of the landing page. Never the default of its image, which is the address of the project. */}}
{{- define "inbox-agent.landingUrl" -}}
{{- if .Values.landing.publicUrl -}}
{{- .Values.landing.publicUrl -}}
{{- else -}}
https://{{ required "set landing.publicUrl or landing.ingressHost" .Values.landing.ingressHost }}
{{- end -}}
{{- end }}

{{- define "inbox-agent.docsUrl" -}}
{{- if .Values.docs.publicUrl -}}
{{- .Values.docs.publicUrl -}}
{{- else -}}
https://{{ required "set docs.publicUrl or docs.ingressHost" .Values.docs.ingressHost }}
{{- end -}}
{{- end }}

{{/* "true" when the values are set without which the legal pages show no text, else empty. */}}
{{- define "inbox-agent.operatorComplete" -}}
{{- with .Values.operator -}}
{{- if and .name .street .postalCode .city .email }}true{{ end -}}
{{- end -}}
{{- end }}

{{/*
The links to the imprint and the privacy policy, for the three static sites: the own addresses,
else the pages of the landing page once the operator is complete, else nothing.
*/}}
{{- define "inbox-agent.legalLinks" -}}
{{- $pages := "" -}}
{{- if and .Values.landing.enabled (include "inbox-agent.operatorComplete" .) -}}
{{- $pages = include "inbox-agent.landingUrl" . | trimSuffix "/" -}}
{{- end -}}
{{- $imprint := .Values.imprintUrl -}}
{{- if and (not $imprint) $pages -}}{{- $imprint = printf "%s/imprint" $pages -}}{{- end -}}
{{- $privacy := .Values.privacyUrl -}}
{{- if and (not $privacy) $pages -}}{{- $privacy = printf "%s/privacy" $pages -}}{{- end -}}
{{- with $imprint }}
- name: STATIC_SERVER_VAR_IMPRINT_URL
  value: {{ . | quote }}
{{- end }}
{{- with $privacy }}
- name: STATIC_SERVER_VAR_PRIVACY_URL
  value: {{ . | quote }}
{{- end }}
{{- end }}

{{/* Format the ordered ISO codes for one language of the privacy page. */}}
{{- define "inbox-agent.providerCountry" -}}
{{- $countries := .root.Files.Get "countries.json" | fromJson -}}
{{- $names := list -}}
{{- range .root.Values.modelProvider.country -}}
  {{- $entry := index $countries . | required (printf "Unknown modelProvider.country code %s" .) -}}
  {{- $names = append $names (index $entry $.locale) -}}
{{- end -}}
{{- $phrase := last $names -}}
{{- if gt (len $names) 1 -}}
  {{- $separator := " oder " -}}
  {{- if eq .locale "en-US" -}}
    {{- $separator = ternary ", or " " or " (gt (len $names) 2) -}}
  {{- end -}}
  {{- $phrase = printf "%s%s%s" (initial $names | join ", ") $separator $phrase -}}
{{- end -}}
{{- if or (gt (len $phrase) 200) (not (regexMatch `^[A-Za-z0-9 \-_.,:@/+()!?#~*]+$` $phrase)) -}}
  {{- fail (printf "modelProvider.country must fit 200 ASCII text characters in %s" .locale) -}}
{{- end -}}
{{- $phrase -}}
{{- end -}}

{{/*
What the legal pages of the landing page show. The image takes any text of a privacy switch as on,
also `false`, so a switch that is off gives no variable. `0` days of backups gives no variable either,
because the page would show "0 days".
*/}}
{{- define "inbox-agent.legalVariables" -}}
{{- if .Values.privacySelfHosting }}
- name: STATIC_SERVER_VAR_PRIVACY_SELF_HOSTING
  value: "true"
{{- end }}
{{- if .Values.privacyHetznerHosting }}
- name: STATIC_SERVER_VAR_PRIVACY_HETZNER_HOSTING
  value: "true"
{{- end }}
{{- if .Values.privacyCloudflare }}
- name: STATIC_SERVER_VAR_PRIVACY_CLOUDFLARE
  value: "true"
{{- end }}
{{- if .Values.privacyHetznerMail }}
- name: STATIC_SERVER_VAR_PRIVACY_HETZNER_MAIL
  value: "true"
{{- end }}
{{- with .Values.privacyHetznerDatabaseBackupDays }}
- name: STATIC_SERVER_VAR_PRIVACY_HETZNER_DATABASE_BACKUP_DAYS
  value: {{ . | int | quote }}
{{- end }}
{{- with .Values.modelProvider.name }}
- name: STATIC_SERVER_VAR_MODEL_PROVIDER_NAME
  value: {{ . | quote }}
{{- end }}
{{- with .Values.modelProvider.country }}
{{- if kindIs "slice" . }}
{{- range $locale := list "de-DE" "en-US" }}
- name: STATIC_SERVER_VAR_MODEL_PROVIDER_COUNTRY_{{ $locale | upper | replace "-" "_" }}
  value: {{ include "inbox-agent.providerCountry" (dict "root" $ "locale" $locale) | quote }}
{{- end }}
{{- else }}
- name: STATIC_SERVER_VAR_MODEL_PROVIDER_COUNTRY
  value: {{ . | quote }}
{{- end }}
{{- end }}
{{- range $key, $value := .Values.operator }}
{{- with $value }}
- name: STATIC_SERVER_VAR_OPERATOR_{{ $key | snakecase | upper }}
  value: {{ . | quote }}
{{- end }}
{{- end }}
{{- end }}
