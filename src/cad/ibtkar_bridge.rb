# encoding: UTF-8
# إضافة مكتب ابتكار للسكتش اب: بتخلي كريم (من برنامج مكتب ابتكار) يشتغل على الموديل المفتوح.
# بتقرا طلبات من فولدر، تنفذها كخطوة Undo واحدة، وتكتب النتيجة. مفيش نت ولا بورت مفتوح.
require 'sketchup.rb'
require 'json'
require 'fileutils'
require 'stringio'

module IbtkarBridge
  VERSION = '2'.freeze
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

  # ===== رسم البلان بدوال ثابتة (مفيش كود حر) =====
  PLAN_NAME = 'IBK Plan'.freeze

  def self.tag(model, name)
    model.layers[name] || model.layers.add(name)
  end

  def self.pt(q, z = 0)
    Geom::Point3d.new(q[0].to_f.mm, q[1].to_f.mm, z.to_f.mm)
  end

  def self.box(ents, pts, z0, z1)
    face = ents.add_face(pts.map { |q| pt(q, z0) })
    return nil unless face
    face.reverse! if face.normal.z < 0
    face.pushpull((z1.to_f - z0.to_f).mm)
    face
  end

  def self.build_plan(model, d)
    old = model.entities.grep(Sketchup::Group).select { |g| g.name == PLAN_NAME }
    model.entities.erase_entities(old) unless old.empty?
    g = model.entities.add_group
    g.name = PLAN_NAME
    walls = 0
    (d['boxes'] || []).each do |b|
      sub = g.entities.add_group
      sub.layer = tag(model, b['tag'] || 'IBK-WALL')
      box(sub.entities, b['pts'], b['z0'], b['z1'])
      if b['glass']
        m = model.materials['IBK Glass'] || model.materials.add('IBK Glass')
        m.color = Sketchup::Color.new(150, 200, 240); m.alpha = 0.35
        sub.material = m
      end
      walls += 1
    end
    floors = 0
    (d['floors'] || []).each do |f|
      sub = g.entities.add_group
      sub.name = f['name'].to_s
      sub.layer = tag(model, 'IBK-FLOOR')
      face = sub.entities.add_face(f['pts'].map { |q| pt(q, 0) })
      face.reverse! if face && face.normal.z < 0
      floors += 1
    end
    placed = 0
    missing = []
    cache = {}
    (d['assets'] || []).each do |a|
      path = a['file'].to_s
      unless File.exist?(path)
        missing << a['id']
        next
      end
      cache[path] ||= model.definitions.load(path)
      t = Geom::Transformation.translation(pt([a['x'], a['y']])) *
          Geom::Transformation.rotation(ORIGIN, Z_AXIS, a['rotation'].to_f.degrees) *
          Geom::Transformation.scaling(a['scale'].to_f.zero? ? 1 : a['scale'].to_f)
      inst = g.entities.add_instance(cache[path], t)
      inst.name = a['id'].to_s
      inst.layer = tag(model, 'IBK-FURN')
      placed += 1
    end
    { walls: walls, floors: floors, assets: placed, missing: missing }
  end

  def self.bbox(model, files)
    res = files.map do |f|
      begin
        before = model.definitions.to_a
        dfn = model.definitions.load(f)
        b = dfn.bounds
        r = { file: f, ok: true, min: [b.min.x.to_mm, b.min.y.to_mm, b.min.z.to_mm].map { |v| v.round(1) }, max: [b.max.x.to_mm, b.max.y.to_mm, b.max.z.to_mm].map { |v| v.round(1) } }
        model.definitions.remove(dfn) if !before.include?(dfn) && dfn.instances.empty? && model.definitions.respond_to?(:remove)
        r
      rescue StandardError => e
        { file: f, ok: false, error: utf8(e.message) }
      end
    end
    { ok: true, result: JSON.generate(res) }
  end

  def self.set_view(model, v)
    cam = model.active_view.camera
    if v == 'top'
      cam.set(Geom::Point3d.new(0, 0, 1000.m), ORIGIN, Y_AXIS)
      cam.perspective = false
    else
      cam.set(Geom::Point3d.new(-30.m, -40.m, 30.m), ORIGIN, Z_AXIS)
      cam.perspective = true
    end
  end

  def self.run(job)
    model = Sketchup.active_model
    return { ok: false, error: 'مفيش موديل مفتوح في السكتش اب.' } unless model
    out = StringIO.new
    old = $stdout
    begin
      if job['op'] == 'shot'
        view = model.active_view
        set_view(model, job['view']) if job['view']
        view.zoom_extents if job['zoom'] || job['view']
        w = [view.vpwidth, (job['maxW'] || 1400).to_i].min
        h = (view.vpheight * w.to_f / view.vpwidth).round
        ok = view.write_image(filename: job['path'], width: w, height: h, antialias: true, transparent: false)
        return { ok: ok ? true : false, path: job['path'], w: w, h: h }
      end
      return bbox(model, job['files'] || []) if job['op'] == 'bbox'
      if job['op'] == 'plan'
        model.start_operation('كريم: رسم البلان', true)
        begin
          r = build_plan(model, job['data'] || {})
          model.commit_operation
          return { ok: true, result: JSON.generate(r) }
        rescue Exception => e # rubocop:disable Lint/RescueException
          model.abort_operation
          raise e
        end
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
