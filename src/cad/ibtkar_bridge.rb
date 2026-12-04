# encoding: UTF-8
# إضافة مكتب ابتكار للسكتش اب: بتخلي كريم (من برنامج مكتب ابتكار) يشتغل على الموديل المفتوح.
# بتقرا طلبات من فولدر، تنفذها كخطوة Undo واحدة، وتكتب النتيجة. مفيش نت ولا بورت مفتوح.
require 'sketchup.rb'
require 'json'
require 'fileutils'
require 'stringio'

module IbtkarBridge
  VERSION = '1'.freeze
  DIR = (ENV['IBTKAR_SKP_DIR'] || File.join(ENV['APPDATA'] || Dir.home, 'Ibtkar Office', 'sketchup-bridge')).freeze
  IN_DIR = File.join(DIR, 'in')
  OUT_DIR = File.join(DIR, 'out')

  @busy = false
  @hb = 0

  def self.start
    FileUtils.mkdir_p(IN_DIR)
    FileUtils.mkdir_p(OUT_DIR)
    @timer ||= UI.start_timer(0.4, true) { tick }
  end

  def self.utf8(s)
    s.to_s.dup.force_encoding('UTF-8').scrub('?')
  end

  def self.heartbeat
    m = Sketchup.active_model
    data = { at: (Time.now.to_f * 1000).to_i, bridge: VERSION, version: Sketchup.version.to_s,
             title: m ? utf8(m.title) : '', path: m ? utf8(m.path) : '' }
    File.write(File.join(DIR, 'alive.json'), JSON.generate(data))
  rescue StandardError
    nil
  end

  def self.tick
    return if @busy
    @busy = true
    begin
      now = Time.now.to_f
      if now - @hb > 2
        heartbeat
        @hb = now
      end
      Dir.glob(File.join(IN_DIR, '*.json')).sort.each do |f|
        job = begin
          JSON.parse(File.read(f, encoding: 'UTF-8'))
        rescue StandardError
          nil
        end
        File.delete(f) rescue nil
        next unless job && job['id']
        res = run(job)
        tmp = File.join(OUT_DIR, "#{job['id']}.tmp")
        File.write(tmp, JSON.generate(res))
        File.rename(tmp, File.join(OUT_DIR, "#{job['id']}.json"))
      end
    rescue StandardError
      nil
    ensure
      @busy = false
    end
  end

  # المتغيرات اللي كريم يقدر يستخدمها في الكود على طول
  def self.scope(model)
    ents = model.active_entities
    sel = model.selection
    mats = model.materials
    defs = model.definitions
    layers = model.layers
    view = model.active_view
    binding
  end

  def self.show(v)
    return v if v.is_a?(String)
    return JSON.generate(v) if v.is_a?(Hash) || v.is_a?(Array)
    v.inspect
  rescue StandardError
    v.inspect
  end

  def self.run(job)
    model = Sketchup.active_model
    return { ok: false, error: 'مفيش موديل مفتوح في السكتش اب.' } unless model
    out = StringIO.new
    old = $stdout
    begin
      if job['op'] == 'shot'
        view = model.active_view
        view.zoom_extents if job['zoom']
        w = [view.vpwidth, (job['maxW'] || 1400).to_i].min
        h = (view.vpheight * w.to_f / view.vpwidth).round
        ok = view.write_image(filename: job['path'], width: w, height: h, antialias: true, transparent: false)
        return { ok: ok ? true : false, path: job['path'], w: w, h: h }
      end
      $stdout = out
      model.start_operation(job['label'] || 'كريم - مكتب ابتكار', true)
      begin
        result = eval(job['code'].to_s, scope(model), 'kareem', 1)
        model.commit_operation
      rescue Exception => e # rubocop:disable Lint/RescueException
        model.abort_operation
        raise e
      end
      { ok: true, result: utf8(show(result))[0, 20_000], output: utf8(out.string)[0, 20_000] }
    rescue Exception => e # rubocop:disable Lint/RescueException
      { ok: false, error: utf8("#{e.class}: #{e.message}"), at: (e.backtrace || []).first(3).map { |x| utf8(x) }, output: utf8(out.string)[0, 5000] }
    ensure
      $stdout = old
    end
  end
end

unless file_loaded?(__FILE__)
  IbtkarBridge.start
  file_loaded(__FILE__)
end
