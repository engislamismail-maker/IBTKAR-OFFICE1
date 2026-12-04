# encoding: UTF-8
# إضافة مكتب ابتكار للسكتش اب: بتخلي كريم (من برنامج مكتب ابتكار) يشتغل على الموديل المفتوح.
# بتقرا طلبات من فولدر، تنفذها كخطوة Undo واحدة، وتكتب النتيجة. مفيش نت ولا بورت مفتوح.
require 'sketchup.rb'
require 'json'
require 'fileutils'
require 'stringio'

module IbtkarBridge
  VERSION = '3'.freeze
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

  # خامات معمارية بسيطة
  def self.mat(model, name, rgb, alpha = nil)
    m = model.materials[name] || model.materials.add(name)
    m.color = Sketchup::Color.new(*rgb)
    m.alpha = alpha if alpha
    m
  end

  # نقطة على الحيطة: s على طولها من نقطة a، و off عمودي عليها (من الخط النص)، و z ارتفاع (كله مللي)
  def self.wp(w, s, off, z)
    a = w['a']; d = w['d']; n = w['n']
    Geom::Point3d.new((a[0] + d[0] * s + n[0] * off).to_f.mm, (a[1] + d[1] * s + n[1] * off).to_f.mm, z.to_f.mm)
  end

  # بوكس مقفول جوه جروب لوحده: s0..s1 على طول الحيطة، off0..off1 في التخانة، z0..z1 ارتفاع
  def self.wbox(parent, w, s0, s1, off0, off1, z0, z1, material = nil, name = nil)
    g = parent.entities.add_group
    g.name = name if name
    face = g.entities.add_face([wp(w, s0, off0, z0), wp(w, s1, off0, z0), wp(w, s1, off1, z0), wp(w, s0, off1, z0)])
    return g unless face
    face.reverse! if face.normal.z < 0
    face.pushpull((z1.to_f - z0.to_f).mm)
    g.material = material if material
    g
  end

  # حيطة = جسم واحد، والفتحات بتتخرم فيه (pushpull لحد الوش التاني)
  def self.build_wall(model, parent, w, m)
    t = w['t'].to_f
    g = parent.entities.add_group
    g.name = "IBK Wall #{w['id']}"
    g.layer = tag(model, 'IBK-WALL')
    ents = g.entities
    base = ents.add_face([wp(w, w['s0'], t / 2, 0), wp(w, w['s1'], t / 2, 0), wp(w, w['s1'], -t / 2, 0), wp(w, w['s0'], -t / 2, 0)])
    return g unless base
    base.reverse! if base.normal.z < 0
    base.pushpull(w['h'].to_f.mm)
    nvec = Geom::Vector3d.new(w['n'][0].to_f, w['n'][1].to_f, 0)
    (w['openings'] || []).each do |o|
      f = ents.add_face([wp(w, o['t0'], t / 2, o['z0']), wp(w, o['t1'], t / 2, o['z0']), wp(w, o['t1'], t / 2, o['z1']), wp(w, o['t0'], t / 2, o['z1'])])
      next unless f
      dist = f.normal.dot(nvec) > 0 ? -t : t
      f.pushpull(dist.mm) rescue nil
    end
    g.material = m[:wall]
    g
  end

  # باب: حلق (جنبين + راس) وضلفة 40 مم مفتوحة 35 درجة ناحية الفتح
  def self.build_door(model, parent, w, o, m)
    t = w['t'].to_f; fw = 50.0
    g = parent.entities.add_group
    g.name = "IBK Door #{o['id']}"
    g.layer = tag(model, 'IBK-DOOR')
    t0 = o['t0'].to_f; t1 = o['t1'].to_f; z1 = o['z1'].to_f
    wbox(g, w, t0, t0 + fw, -t / 2, t / 2, 0, z1, m[:frame])
    wbox(g, w, t1 - fw, t1, -t / 2, t / 2, 0, z1, m[:frame])
    wbox(g, w, t0 + fw, t1 - fw, -t / 2, t / 2, z1 - fw, z1, m[:frame])
    side = o['side'].to_i == -1 ? -1 : 1
    left = o['swing'] != 'right'
    hs = left ? t0 + fw : t1 - fw
    dir = left ? 1 : -1
    face_off = side * t / 2
    leaf_w = (t1 - t0) - 2 * fw
    s_a, s_b = [hs, hs + dir * leaf_w].minmax
    o_a, o_b = [face_off, face_off - side * 40].minmax
    leaf = wbox(g, w, s_a, s_b, o_a, o_b, 0, z1 - fw - 5, m[:leaf], 'leaf')
    hinge = wp(w, hs, face_off, 0)
    leaf.transform!(Geom::Transformation.rotation(hinge, Z_AXIS, (35.0 * dir * side).degrees))
    g
  end

  # شباك: إطار ألوميتال 50 مم بعمق 60 مم في نص الحيطة + لوح إزاز
  def self.build_window(model, parent, w, o, m)
    fw = 50.0; dp = 30.0
    g = parent.entities.add_group
    g.name = "IBK Window #{o['id']}"
    g.layer = tag(model, 'IBK-WIN')
    t0 = o['t0'].to_f; t1 = o['t1'].to_f; z0 = o['z0'].to_f; z1 = o['z1'].to_f
    wbox(g, w, t0, t1, -dp, dp, z0, z0 + fw, m[:frame])
    wbox(g, w, t0, t1, -dp, dp, z1 - fw, z1, m[:frame])
    wbox(g, w, t0, t0 + fw, -dp, dp, z0 + fw, z1 - fw, m[:frame])
    wbox(g, w, t1 - fw, t1, -dp, dp, z0 + fw, z1 - fw, m[:frame])
    wbox(g, w, t0 + fw, t1 - fw, -3, 3, z0 + fw, z1 - fw, m[:glass], 'glass')
    g
  end

  def self.build_plan(model, d)
    old = model.entities.grep(Sketchup::Group).select { |g| g.name == PLAN_NAME }
    model.entities.erase_entities(old) unless old.empty?
    g = model.entities.add_group
    g.name = PLAN_NAME
    m = {
      wall: mat(model, 'IBK Plaster', [242, 238, 230]),
      floor: mat(model, 'IBK Floor', [214, 200, 178]),
      frame: mat(model, 'IBK Frame', [48, 48, 52]),
      leaf: mat(model, 'IBK Door', [176, 140, 100]),
      glass: mat(model, 'IBK Glass', [170, 205, 235], 0.35),
    }
    walls = 0; doors = 0; windows = 0
    (d['walls'] || []).each do |w|
      build_wall(model, g, w, m)
      walls += 1
      (w['openings'] || []).each do |o|
        if o['type'] == 'door'
          build_door(model, g, w, o, m); doors += 1
        elsif o['type'] == 'window'
          build_window(model, g, w, o, m); windows += 1
        end
      end
    end
    floors = 0
    (d['floors'] || []).each do |f|
      th = (f['thickness'] || 20).to_f
      sub = g.entities.add_group
      sub.name = f['name'].to_s
      sub.layer = tag(model, 'IBK-FLOOR')
      # بلاطة من -20 لـ 0 مم علشان ما تتخانقش مع أي وش على نفس المستوى
      face = sub.entities.add_face(f['pts'].map { |q| pt(q, -th) })
      next unless face
      face.reverse! if face.normal.z < 0
      face.pushpull(th.mm)
      sub.material = m[:floor]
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
    { walls: walls, doors: doors, windows: windows, floors: floors, assets: placed, missing: missing }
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

  def self.plan_group(model)
    model.entities.grep(Sketchup::Group).find { |x| x.name == PLAN_NAME }
  end

  # الكاميرا على حسب حجم البلان نفسه: من فوق (أورثو) أو ٣/٤ أيزو بزاوية 45 درجة
  def self.set_view(model, v)
    g = plan_group(model)
    bb = g ? g.bounds : model.bounds
    c = bb.center
    r = [bb.diagonal.to_f, 1.m.to_f].max
    cam = model.active_view.camera
    if v == 'top'
      cam.set(Geom::Point3d.new(c.x, c.y, c.z + r * 2), c, Y_AXIS)
      cam.perspective = false
    else
      el = 45.degrees; az = 225.degrees
      dir = Geom::Vector3d.new(Math.cos(az) * Math.cos(el), Math.sin(az) * Math.cos(el), Math.sin(el))
      eye = c.offset(dir, r * 1.8)
      cam.set(eye, c, Z_AXIS)
      cam.perspective = true
      cam.fov = 35 rescue nil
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
        g = plan_group(model)
        if job['view'] && g
          view.zoom(g)
        elsif job['zoom'] || job['view']
          view.zoom_extents
        end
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
