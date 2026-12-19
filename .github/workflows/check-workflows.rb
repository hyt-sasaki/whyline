# frozen_string_literal: true

require "json"
require "net/http"
require "yaml"

# The publisher's check run means only that the status was written.
STATUS_CONTEXTS = { ["cross-review.yml", "publish-status"] => "cross-review" }.freeze
PR_EVENTS = %w[pull_request pull_request_review].freeze
GUIDE = ".github/workflows/AGENTS.md"

def branch_rules
  return JSON.parse(File.read(ARGV[1])) if ARGV.length == 2 && ARGV[0] == "--rules"
  raise ArgumentError, "使い方: check-workflows.rb [--rules <API 応答の JSON>]" unless ARGV.empty?

  repo = ENV.fetch("GITHUB_REPOSITORY", "hyt-sasaki/whyline")
  raise ArgumentError, "GITHUB_REPOSITORY は owner/repo の形にしてください" unless repo.match?(%r{\A[\w.-]+/[\w.-]+\z})

  uri = URI("https://api.github.com/repos/#{repo}/rules/branches/main")
  request = Net::HTTP::Get.new(uri)
  request["Accept"] = "application/vnd.github+json"
  token = ENV["GITHUB_TOKEN"]
  request["Authorization"] = "Bearer #{token}" if token && !token.empty?
  response = Net::HTTP.start(uri.host, uri.port, use_ssl: true, open_timeout: 10, read_timeout: 15) do |http|
    http.request(request)
  end
  raise "main の ruleset が読めません（HTTP #{response.code}）" unless response.is_a?(Net::HTTPSuccess)

  JSON.parse(response.body)
end

def required_contexts(rules)
  raise "main の ruleset の応答が一覧ではありません" unless rules.is_a?(Array)

  rules.select { |rule| rule.fetch("type") == "required_status_checks" }
       .flat_map { |rule| rule.fetch("parameters").fetch("required_status_checks") }
       .map { |check| check.fetch("context") }
end

def pr_workflow?(workflow)
  # Psych は引用符のない YAML の on を YAML 1.1 の真偽値として読む。
  events = workflow.fetch("on") { workflow.fetch(true, []) }
  events = events.keys if events.is_a?(Hash)
  !(Array(events) & PR_EVENTS).empty?
end

def violations(file, required)
  workflow = YAML.safe_load(File.read(file), aliases: true)
  checks_pr = pr_workflow?(workflow)
  workflow.fetch("jobs").flat_map do |id, job|
    name = job.fetch("name", id)
    context = STATUS_CONTEXTS.fetch([File.basename(file), id], name)
    location = "#{File.basename(file)}: job `#{name}`"
    lines = []
    if checks_pr && !required.include?(context)
      lines << "#{location} の `#{context}` は必須の検査に入っていません。差分で判定できてマージを止める検査なら、管理者に ruleset への追加を頼んでください。それ以外は週1の点検に回してください（#{GUIDE}）。"
    end
    lines << "#{location} に continue-on-error があります。必須の検査なら削除し、警告だけなら週1の点検に回してください（#{GUIDE}）。" if job.key?("continue-on-error")
    job.fetch("steps", []).each_with_index do |step, index|
      next unless step.key?("continue-on-error")

      lines << "#{location} の step #{index + 1} に continue-on-error があります。必須の検査なら削除し、警告だけなら週1の点検に回してください（#{GUIDE}）。"
    end
    lines
  end
end

begin
  required = required_contexts(branch_rules)
  files = Dir.glob(File.join(__dir__, "*.{yml,yaml}")).sort
  raise "workflow が見つかりません" if files.empty?

  problems = files.flat_map { |file| violations(file, required) }
  problems.each { |line| warn line }
  puts "workflow の照合: #{files.length} 件、違反 0 件" if problems.empty?
  exit(problems.empty? ? 0 : 1)
rescue StandardError => error
  warn "workflow を照合できません: #{error.message}"
  exit 2
end
