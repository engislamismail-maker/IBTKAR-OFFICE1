/* global THREE */
// مكتب ابتكار 3D: المبنى نفسه من ملف إسلام (ibtkar_interactive_3d_building.html، محفوظ في assets/office-3d-source.html)
// والشخصيات بتفضل عناصر HTML فوق الكانفاس، بنحسب مكانها على الشاشة من مكانها جوه المبنى كل فريم.
(function () {
    /**
     * Global State & Scene Variables
     */
    let scene, camera, renderer, controls;
    let isNightMode = true;
    let isAutoRotating = false;
    let showLabels = true;
    const keysPressed = {};
    const materials = {};
    const floatingLabels = [];
    const sceneLights = {
      ambient: null,
      hemi: null,
      sun: null,
      warmLights: []
    };

    const cameraTransition = {
      active: false,
      targetPos: new THREE.Vector3(),
      targetLookAt: new THREE.Vector3()
    };

    /**
     * Camera Presets for All Rooms (360° & Interior Zoom)
     */
    const ROOM_VIEWS = {
      overview: {
        title: 'نظرة عامة شاملة — اسحب للدوران 360° وقم بالزوم للدخول',
        pos: new THREE.Vector3(14.5, 11.8, 15.5),
        target: new THREE.Vector3(0, 1.8, 0)
      },
      cafe: {
        title: 'الكافيتيريا (Cafeteria) — بار القهوة، فاترينة المخبوزات، وجلسات الاستراحة',
        pos: new THREE.Vector3(-0.2, 2.5, 4.8),
        target: new THREE.Vector3(-0.4, 1.3, -1.2)
      },
      showroom: {
        title: 'الجاليري والشوروم (Material Showroom) — عينات الرخام، السيراميك، الأقمشة، والسبوتات',
        pos: new THREE.Vector3(-2.6, 2.2, 3.6),
        target: new THREE.Vector3(-4.6, 1.3, -1.2)
      },
      chairman: {
        title: 'مكتب المدير التنفيذي — الدور الثاني (تجاليد خشبية وجلسة استقبال)',
        pos: new THREE.Vector3(-2.6, 5.4, 3.4),
        target: new THREE.Vector3(-4.6, 4.1, -1.5)
      },
      meeting: {
        title: 'غرفة الاجتماعات الزجاجية — الدور الثاني',
        pos: new THREE.Vector3(0.4, 5.4, 3.2),
        target: new THREE.Vector3(-1.3, 4.1, -1.5)
      },
      workshop: {
        title: 'الورشة (Workshop & Makerspace) — لوحة الأدوات، طابعة 3D، وطاولة العمل',
        pos: new THREE.Vector3(5.6, 5.6, 3.4),
        target: new THREE.Vector3(3.4, 4.1, -1.5)
      },
      workspace: {
        title: 'منطقة عمل الفريق (Staff Workspace) — 12 محطة عمل متقابلة وشاشات مزدوجة',
        pos: new THREE.Vector3(6.8, 3.4, 5.8),
        target: new THREE.Vector3(3.6, 1.0, 0.5)
      },
      reception: {
        title: 'منطقة الاستقبال والترفيه — كاونتر IBTKAR وطاولة البينج بونج',
        pos: new THREE.Vector3(1.5, 2.8, 7.6),
        target: new THREE.Vector3(-0.6, 1.0, 2.6)
      }
    };

    /**
     * Toggle UI Helpers
     */
    function toggleLighting() {
      isNightMode = !isNightMode;
      const icon = { textContent: '' }; const text = { textContent: '' };

      if (isNightMode) {
        scene.background.setHex(0x161922);
        scene.fog.color.setHex(0x161922);
        sceneLights.ambient.intensity = 0.48;
        sceneLights.hemi.intensity = 0.55;
        sceneLights.sun.intensity = 0.75;
        sceneLights.sun.color.setHex(0xffe6cc);
        sceneLights.warmLights.forEach(l => l.intensity = l.userData.nightIntensity || 1.2);
        icon.textContent = '🌙';
        text.textContent = 'إضاءة مسائية';
      } else {
        scene.background.setHex(0xdbe6f2);
        scene.fog.color.setHex(0xdbe6f2);
        sceneLights.ambient.intensity = 0.85;
        sceneLights.hemi.intensity = 0.95;
        sceneLights.sun.intensity = 1.45;
        sceneLights.sun.color.setHex(0xffffff);
        sceneLights.warmLights.forEach(l => l.intensity = 0.35);
        icon.textContent = '☀️';
        text.textContent = 'إضاءة نهارية';
      }
      if (renderer) renderer.shadowMap.needsUpdate = true;
      invalidate();
    }

    /**
     * Procedural Canvas Textures (Wood Planks, IBTKAR Logo, Tool Pegboard)
     */
    function createWoodFloorTexture() {
      const canvas = document.createElement('canvas');
      canvas.width = 512;
      canvas.height = 512;
      const ctx = canvas.getContext('2d');
      ctx.fillStyle = '#c89b6e';
      ctx.fillRect(0, 0, 512, 512);

      const plankH = 32;
      for (let y = 0; y < 512; y += plankH) {
        const shade = (Math.random() - 0.5) * 18;
        ctx.fillStyle = `rgb(${200 + shade}, ${152 + shade}, ${105 + shade})`;
        ctx.fillRect(0, y + 1, 512, plankH - 2);
        ctx.fillStyle = 'rgba(90, 55, 25, 0.25)';
        ctx.fillRect(0, y, 512, 1.5);
      }
      const tex = new THREE.CanvasTexture(canvas);
      tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
      tex.repeat.set(4, 3);
      return tex;
    }

    function createLogoTexture(bgHex = '#9e3328', textHex = '#f5e6d3') {
      const canvas = document.createElement('canvas');
      canvas.width = 512;
      canvas.height = 160;
      const ctx = canvas.getContext('2d');
      ctx.fillStyle = bgHex;
      ctx.fillRect(0, 0, 512, 160);
      ctx.strokeStyle = 'rgba(255,255,255,0.22)';
      ctx.lineWidth = 6;
      ctx.strokeRect(8, 8, 496, 144);

      ctx.fillStyle = textHex;
      ctx.font = '800 68px Inter, Arial, sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText('IBTKAR', 256, 84);
      return new THREE.CanvasTexture(canvas);
    }

    function createPegboardTexture() {
      const canvas = document.createElement('canvas');
      canvas.width = 512;
      canvas.height = 256;
      const ctx = canvas.getContext('2d');
      ctx.fillStyle = '#e5e7eb';
      ctx.fillRect(0, 0, 512, 256);

      ctx.fillStyle = '#9ca3af';
      for (let x = 12; x < 512; x += 16) {
        for (let y = 12; y < 256; y += 16) {
          ctx.beginPath();
          ctx.arc(x, y, 2, 0, Math.PI * 2);
          ctx.fill();
        }
      }
      // Painted tool silhouettes
      const toolColors = ['#b91c1c', '#1d4ed8', '#374151', '#d97706'];
      for (let i = 0; i < 14; i++) {
        ctx.fillStyle = toolColors[i % toolColors.length];
        ctx.fillRect(30 + i * 32, 35, 10, 55 + (i % 3) * 18);
        ctx.fillRect(26 + i * 32, 140, 18, 45);
      }
      return new THREE.CanvasTexture(canvas);
    }

    /**
     * Initialize Shared Named Materials (Used for Scene + .MTL Export)
     */
    function initMaterials() {
      const woodTex = createWoodFloorTexture();
      materials.woodFloor = new THREE.MeshStandardMaterial({ name: 'WoodFloor', map: woodTex, roughness: 0.55, metalness: 0.05 });
      materials.wallCream = new THREE.MeshStandardMaterial({ name: 'WallCream', color: 0xf4efe6, roughness: 0.8 });
      materials.brandRed = new THREE.MeshStandardMaterial({ name: 'BrandRed', color: 0xa63429, roughness: 0.5 });
      materials.woodSlat = new THREE.MeshStandardMaterial({ name: 'WoodSlat', color: 0x9c663b, roughness: 0.5 });
      materials.darkWood = new THREE.MeshStandardMaterial({ name: 'DarkWood', color: 0x4a2511, roughness: 0.4 });
      materials.blackMetal = new THREE.MeshStandardMaterial({ name: 'BlackMetal', color: 0x1e2026, roughness: 0.35, metalness: 0.75 });
      materials.brass = new THREE.MeshStandardMaterial({ name: 'BrassGold', color: 0xd4a348, roughness: 0.25, metalness: 0.85 });
      materials.chrome = new THREE.MeshStandardMaterial({ name: 'Chrome', color: 0xd9dde3, roughness: 0.2, metalness: 0.9 });
      materials.glass = new THREE.MeshPhysicalMaterial({
        name: 'ArchitecturalGlass',
        color: 0xcce8ff,
        transparent: true,
        opacity: 0.28,
        roughness: 0.08,
        metalness: 0.1
      });
      materials.leatherBrown = new THREE.MeshStandardMaterial({ name: 'LeatherBrown', color: 0x5c2e16, roughness: 0.45 });
      materials.fabricGrey = new THREE.MeshStandardMaterial({ name: 'FabricGrey', color: 0x6b7280, roughness: 0.85 });
      materials.deskTop = new THREE.MeshStandardMaterial({ name: 'DeskWoodTop', color: 0xd7a876, roughness: 0.45 });
      materials.screenGlow = new THREE.MeshStandardMaterial({ name: 'MonitorScreen', color: 0x1e293b, emissive: 0x1d4ed8, emissiveIntensity: 0.35, roughness: 0.2 });
      materials.pingPongBlue = new THREE.MeshStandardMaterial({ name: 'PingPongSurface', color: 0x1e293b, roughness: 0.4 });
      materials.plantGreen = new THREE.MeshStandardMaterial({ name: 'FoliageGreen', color: 0x2d6a4f, roughness: 0.7 });
      materials.pavement = new THREE.MeshStandardMaterial({ name: 'ExteriorPavement', color: 0x3b3f4a, roughness: 0.9 });
      materials.grass = new THREE.MeshStandardMaterial({ name: 'ExteriorGrass', color: 0x2d5a36, roughness: 0.9 });
      materials.logoRed = new THREE.MeshStandardMaterial({ name: 'IBTKAR_Logo_Red', map: createLogoTexture('#9e3328', '#f8fafc'), roughness: 0.4 });
      materials.logoWood = new THREE.MeshStandardMaterial({ name: 'IBTKAR_Logo_Wood', map: createLogoTexture('#8c5830', '#fff7ed'), roughness: 0.45 });
      materials.pegboard = new THREE.MeshStandardMaterial({ name: 'WorkshopPegboard', map: createPegboardTexture(), roughness: 0.6 });
    }

    /**
     * Setup Scene Lighting (Ambient, Directional Sun, & Warm Interior Spot/Point Lights)
     */
    function setupLighting() {
      sceneLights.ambient = new THREE.AmbientLight(0xffffff, 0.48);
      scene.add(sceneLights.ambient);

      sceneLights.hemi = new THREE.HemisphereLight(0xfff5e4, 0x2a2f3d, 0.55);
      scene.add(sceneLights.hemi);

      sceneLights.sun = new THREE.DirectionalLight(0xffe6cc, 0.85);
      sceneLights.sun.position.set(16, 24, 18);
      sceneLights.sun.castShadow = true;
      sceneLights.sun.shadow.mapSize.width = 1024;
      sceneLights.sun.shadow.mapSize.height = 1024;
      sceneLights.sun.shadow.camera.near = 2;
      sceneLights.sun.shadow.camera.far = 65;
      const d = 16;
      sceneLights.sun.shadow.camera.left = -d;
      sceneLights.sun.shadow.camera.right = d;
      sceneLights.sun.shadow.camera.top = d;
      sceneLights.sun.shadow.camera.bottom = -d;
      scene.add(sceneLights.sun);

      function addWarmLight(x, y, z, intensity = 1.2, distance = 8) {
        const pt = new THREE.PointLight(0xffb86c, intensity, distance);
        pt.position.set(x, y, z);
        pt.userData.nightIntensity = intensity;
        scene.add(pt);
        sceneLights.warmLights.push(pt);
      }

      // Dedicated Interior Warm Lights
      addWarmLight(-0.4, 2.4, -1.2, 1.6, 7.5);  // Cafeteria Warm Glow
      addWarmLight(-4.6, 2.5, -0.8, 1.4, 7.0);  // Showroom Spot Glow
      addWarmLight(3.6, 2.6, 0.5, 1.3, 8.5);    // Staff Workspace
      addWarmLight(-4.6, 5.4, -1.0, 1.3, 7.0);  // Chairman Office
      addWarmLight(3.4, 5.5, -1.0, 1.4, 8.0);   // Workshop
    }

    /**
     * Reusable Helper Builders (Plants, Chairs, Mesh Factory)
     */
    function makeBox(w, h, d, mat, x, y, z, shadow = true) {
      const mesh = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat);
      mesh.position.set(x, y, z);
      mesh.castShadow = shadow;
      mesh.receiveShadow = true;
      return mesh;
    }

    function createPlant(x, y, z, scale = 1.0) {
      const group = new THREE.Group();
      const pot = new THREE.Mesh(new THREE.CylinderGeometry(0.18 * scale, 0.14 * scale, 0.34 * scale, 12), materials.wallCream);
      pot.position.y = 0.17 * scale;
      pot.castShadow = true;
      group.add(pot);

      for (let i = 0; i < 6; i++) {
        const leaf = new THREE.Mesh(new THREE.SphereGeometry(0.16 * scale, 8, 8), materials.plantGreen);
        const angle = (i / 6) * Math.PI * 2;
        leaf.position.set(Math.cos(angle) * 0.1 * scale, (0.42 + (i % 2) * 0.12) * scale, Math.sin(angle) * 0.1 * scale);
        leaf.scale.set(0.8, 1.4, 0.8);
        leaf.castShadow = true;
        group.add(leaf);
      }
      group.position.set(x, y, z);
      return group;
    }

    function createOfficeChair(x, y, z, rotY = 0) {
      const chair = new THREE.Group();
      // Base & stem
      const base = new THREE.Mesh(new THREE.CylinderGeometry(0.22, 0.24, 0.04, 12), materials.blackMetal);
      base.position.y = 0.04;
      chair.add(base);
      const stem = new THREE.Mesh(new THREE.CylinderGeometry(0.03, 0.03, 0.38, 8), materials.chrome);
      stem.position.y = 0.23;
      chair.add(stem);
      // Seat & Backrest
      chair.add(makeBox(0.44, 0.06, 0.42, materials.blackMetal, 0, 0.43, 0));
      chair.add(makeBox(0.42, 0.44, 0.06, materials.blackMetal, 0, 0.67, -0.18));
      // Armrests
      chair.add(makeBox(0.04, 0.18, 0.26, materials.blackMetal, -0.22, 0.54, -0.02));
      chair.add(makeBox(0.04, 0.18, 0.26, materials.blackMetal, 0.22, 0.54, -0.02));

      chair.position.set(x, y, z);
      chair.rotation.y = rotY;
      return chair;
    }

    /**
     * Build Exterior Urban Context (Pavement, Greenery, Street Lamps, Neighboring Facade)
     */
    function buildEnvironment() {
      const env = new THREE.Group();
      env.name = 'ExteriorEnvironment';

      // Main Courtyard Ground
      const ground = new THREE.Mesh(new THREE.PlaneGeometry(60, 60), materials.pavement);
      ground.rotation.x = -Math.PI / 2;
      ground.position.y = -0.02;
      ground.receiveShadow = true;
      env.add(ground);

      // Front Right Green Lawn Strip & Benches
      env.add(makeBox(8.5, 0.12, 2.2, materials.grass, 3.2, 0.04, 6.2));
      env.add(makeBox(1.5, 0.42, 0.45, materials.woodSlat, 1.5, 0.21, 5.2));
      env.add(makeBox(1.5, 0.42, 0.45, materials.woodSlat, 4.6, 0.21, 5.2));

      // Street Light Poles
      [[-7.2, 4.5], [7.4, 3.2], [7.4, -3.5]].forEach(([lx, lz]) => {
        env.add(makeBox(0.08, 3.8, 0.08, materials.blackMetal, lx, 1.9, lz));
        env.add(makeBox(0.55, 0.06, 0.18, materials.blackMetal, lx - 0.2, 3.8, lz));
      });

      // Left Iron Fence
      for (let z = -4.5; z <= 5.5; z += 0.35) {
        env.add(makeBox(0.04, 1.8, 0.04, materials.blackMetal, -7.6, 0.9, z));
      }
      env.add(makeBox(0.06, 0.06, 10.2, materials.blackMetal, -7.6, 1.75, 0.5));

      // Stylized Exterior Trees
      [[-8.5, -3.5], [-8.5, 2.0], [8.5, -2.5], [8.5, 4.0], [-3.0, -5.5], [4.0, -5.5]].forEach(([tx, tz]) => {
        const trunk = new THREE.Mesh(new THREE.CylinderGeometry(0.14, 0.18, 1.6, 8), materials.darkWood);
        trunk.position.set(tx, 0.8, tz);
        env.add(trunk);
        const crown = new THREE.Mesh(new THREE.DodecahedronGeometry(0.95, 1), materials.plantGreen);
        crown.position.set(tx, 2.1, tz);
        crown.castShadow = true;
        env.add(crown);
      });

      scene.add(env);
    }

    /**
     * Build Main Two-Story Architectural Structure, Stairs, Railings & Brand Walls
     */
    function buildArchitecture() {
      const arch = new THREE.Group();
      arch.name = 'BuildingArchitecture';

      // Ground Floor Base Slab (13m x 8.4m)
      arch.add(makeBox(13.2, 0.24, 8.6, materials.wallCream, 0, 0.12, 0));
      arch.add(makeBox(13.0, 0.04, 8.4, materials.woodFloor, 0, 0.25, 0));

      // Back Exterior Wall (Full Two-Story Height: 6.2m)
      arch.add(makeBox(13.2, 6.2, 0.28, materials.wallCream, 0, 3.1, -4.2));

      // Left Exterior Wall
      arch.add(makeBox(0.28, 6.2, 8.6, materials.wallCream, -6.5, 3.1, 0));

      // Second Floor Slab (Mezzanine / Upper Deck at Y = 3.1m)
      // Covers Left Side (Chairman + Meeting: X from -6.5 to 0.2) & Right Side (Workshop: X from 1.6 to 6.5)
      // Open double-height atrium gap in center-front so Cafeteria & Stairs are 100% visible!
      arch.add(makeBox(6.7, 0.24, 7.6, materials.wallCream, -3.15, 3.1, -0.3));
      arch.add(makeBox(6.6, 0.04, 7.5, materials.woodFloor, -3.15, 3.23, -0.3));

      arch.add(makeBox(4.9, 0.24, 5.4, materials.wallCream, 4.05, 3.1, -1.4));
      arch.add(makeBox(4.8, 0.04, 5.3, materials.woodFloor, 4.05, 3.23, -1.4));

      // Iconic Red Brand Feature Wall on Right Side (Below Workshop, Behind Staff Desks)
      arch.add(makeBox(4.9, 2.95, 0.35, materials.brandRed, 4.05, 1.65, -1.8));
      // Large 3D IBTKAR Sign on the Red Wall
      arch.add(makeBox(2.6, 0.72, 0.08, materials.logoRed, 4.1, 2.1, -1.58));

      // Upper Floor Partition Walls (Chairman, Meeting Room, Hallway, Workshop)
      arch.add(makeBox(0.18, 2.8, 4.8, materials.woodSlat, -3.1, 4.6, -1.7)); // Between Chairman & Meeting
      arch.add(makeBox(0.16, 2.8, 4.8, materials.glass, -0.1, 4.6, -1.7));    // Glass wall of Meeting Room
      arch.add(makeBox(0.18, 2.8, 4.8, materials.wallCream, 1.65, 4.6, -1.7)); // Workshop Left Wall

      // Upper Floor Front Safety Railings (Black Steel)
      arch.add(makeBox(6.7, 0.06, 0.06, materials.blackMetal, -3.15, 4.15, 3.4));
      for (let rx = -6.4; rx <= 0.1; rx += 0.35) {
        arch.add(makeBox(0.03, 0.9, 0.03, materials.blackMetal, rx, 3.7, 3.4));
      }
      arch.add(makeBox(4.9, 0.06, 0.06, materials.blackMetal, 4.05, 4.15, 1.2));
      for (let rx = 1.7; rx <= 6.4; rx += 0.35) {
        arch.add(makeBox(0.03, 0.9, 0.03, materials.blackMetal, rx, 3.7, 1.2));
      }

      // Open Wooden Staircase Connecting Ground Floor to Upper Landing (X = 0.85)
      const numSteps = 13;
      for (let i = 0; i < numSteps; i++) {
        const sy = 0.38 + i * 0.22;
        const sz = 2.6 - i * 0.28;
        arch.add(makeBox(1.15, 0.08, 0.32, materials.deskTop, 0.85, sy, sz));
      }
      // Stair Glass & Black Steel Handrails
      const railLen = 4.3;
      const railLeft = makeBox(0.05, 0.85, railLen, materials.glass, 0.28, 2.05, 0.85);
      railLeft.rotation.x = 0.65;
      arch.add(railLeft);
      const railRight = makeBox(0.05, 0.85, railLen, materials.glass, 1.42, 2.05, 0.85);
      railRight.rotation.x = 0.65;
      arch.add(railRight);

      scene.add(arch);
    }

    /**
     * Build Ground Floor Interiors:
     * 1. Material Showroom / Gallery (Left, under Chairman & Meeting Room)
     * 2. Cafeteria / Coffee Bar (Center, open and illuminated)
     * 3. Reception & Ping-Pong Lounge (Center-Front)
     * 4. Staff Workspace with 12 Desks (Right, in front of Red Wall)
     */
    function buildGroundFloorInteriors() {
      const gf = new THREE.Group();
      gf.name = 'GroundFloorInteriors';

      // =========================================================
      // 1. MATERIAL SHOWROOM & GALLERY (Left: X = -6.3 to -2.2)
      // =========================================================
      // Glass enclosure front & right
      gf.add(makeBox(4.1, 2.7, 0.08, materials.glass, -4.3, 1.6, 2.2));
      gf.add(makeBox(0.08, 2.7, 5.8, materials.glass, -2.2, 1.6, -0.7));

      // Back Wall Marble & Ceramic Tile Sample Display Rack
      gf.add(makeBox(3.8, 2.3, 0.16, materials.darkWood, -4.35, 1.45, -3.9));
      const tilePalette = [0xf8fafc, 0x1e293b, 0xd6d3d1, 0x92400e, 0xe2e8f0, 0x475569, 0xfef3c7, 0x334155];
      for (let row = 0; row < 2; row++) {
        for (let col = 0; col < 6; col++) {
          const tileMat = new THREE.MeshStandardMaterial({
            name: `SampleTile_${row}_${col}`,
            color: tilePalette[(row * 6 + col) % tilePalette.length],
            roughness: col % 2 === 0 ? 0.15 : 0.75,
            metalness: 0.1
          });
          gf.add(makeBox(0.48, 0.72, 0.05, tileMat, -5.8 + col * 0.58, 1.0 + row * 0.9, -3.78));
        }
      }

      // Left Wall Electrical Switches, Sockets & Illuminated Spotlights Board
      gf.add(makeBox(0.16, 2.3, 4.4, materials.blackMetal, -6.28, 1.45, -1.2));
      // Glowing Spotlight Strip at top of electrical board
      const spotBarMat = new THREE.MeshStandardMaterial({ name: 'ShowroomSpotBar', color: 0xffffff, emissive: 0xffedd5, emissiveIntensity: 1.5 });
      gf.add(makeBox(0.12, 0.1, 4.2, spotBarMat, -6.22, 2.48, -1.2));

      const switchColors = [0xd4a348, 0x111827, 0xf9fafb, 0x9ca3af, 0xb45309];
      for (let r = 0; r < 3; r++) {
        for (let c = 0; c < 7; c++) {
          const swMat = new THREE.MeshStandardMaterial({
            name: `SwitchPlate_${c}`,
            color: switchColors[(r + c) % switchColors.length],
            roughness: 0.25,
            metalness: 0.65
          });
          gf.add(makeBox(0.04, 0.22, 0.22, swMat, -6.18, 0.95 + r * 0.48, -3.0 + c * 0.58));
        }
      }

      // Fabric & Curtain Swatches Rack on Right Glass Partition
      gf.add(makeBox(0.14, 2.1, 2.6, materials.woodSlat, -2.35, 1.35, -1.8));
      const fabricColors = [0x991b1b, 0x1e40af, 0x065f46, 0xd97706, 0x4b5563, 0xf3f4f6, 0x7c2d12];
      for (let i = 0; i < 7; i++) {
        const fabMat = new THREE.MeshStandardMaterial({ name: `FabricSwatch_${i}`, color: fabricColors[i], roughness: 0.9 });
        gf.add(makeBox(0.08, 1.35, 0.26, fabMat, -2.42, 1.4, -2.85 + i * 0.34));
      }

      // Center Consultation & Material Inspection Table
      gf.add(makeBox(1.5, 0.08, 0.9, materials.deskTop, -4.3, 0.82, -0.6));
      gf.add(makeBox(1.3, 0.78, 0.7, materials.blackMetal, -4.3, 0.41, -0.6));
      gf.add(createOfficeChair(-4.3, 0.26, -1.35, 0));
      gf.add(createOfficeChair(-4.3, 0.26, 0.15, Math.PI));

      // =========================================================
      // 2. CAFETERIA / COFFEE BAR (Center: X = -1.9 to 0.2)
      // =========================================================
      // L-Shaped Curved-Style Wooden & Brass Bar Counter
      gf.add(makeBox(2.2, 1.05, 0.65, materials.woodSlat, -0.85, 0.78, -0.65));
      gf.add(makeBox(2.26, 0.08, 0.72, materials.wallCream, -0.85, 1.32, -0.65)); // Countertop
      gf.add(makeBox(2.22, 0.06, 0.67, materials.brass, -0.85, 0.32, -0.65));     // Brass kickplate

      // Side Return Counter & Glass Pastry Display Case
      gf.add(makeBox(0.65, 1.05, 1.8, materials.woodSlat, -1.65, 0.78, -1.65));
      gf.add(makeBox(0.55, 0.48, 0.85, materials.glass, -1.65, 1.56, -1.2));

      // Professional Espresso Machine & Grinder on Back Counter
      gf.add(makeBox(1.9, 0.95, 0.6, materials.blackMetal, -0.85, 0.72, -3.4));
      gf.add(makeBox(0.65, 0.42, 0.4, materials.chrome, -1.2, 1.4, -3.35)); // Espresso machine
      gf.add(makeBox(0.24, 0.38, 0.24, materials.brass, -0.55, 1.38, -3.35)); // Coffee grinder

      // Back Wall Illuminated Coffee Shelves & Jars
      for (let s = 0; s < 3; s++) {
        const sy = 1.85 + s * 0.45;
        gf.add(makeBox(2.0, 0.05, 0.32, materials.deskTop, -0.85, sy, -3.85));
        for (let j = 0; j < 5; j++) {
          const jarMat = j % 2 === 0 ? materials.brass : materials.brandRed;
          gf.add(makeBox(0.22, 0.26, 0.2, jarMat, -1.6 + j * 0.38, sy + 0.16, -3.82));
        }
      }

      // 3 Hanging Brass Pendant Lights over Cafeteria Bar
      const bulbMat = new THREE.MeshStandardMaterial({ name: 'WarmBulb', color: 0xfffbeb, emissive: 0xfbbf24, emissiveIntensity: 2.0 });
      [-1.45, -0.85, -0.25].forEach(px => {
        gf.add(makeBox(0.02, 0.75, 0.02, materials.blackMetal, px, 2.65, -0.65));
        const shade = new THREE.Mesh(new THREE.ConeGeometry(0.14, 0.18, 12), materials.brass);
        shade.position.set(px, 2.25, -0.65);
        gf.add(shade);
        const bulb = new THREE.Mesh(new THREE.SphereGeometry(0.06, 8, 8), bulbMat);
        bulb.position.set(px, 2.15, -0.65);
        gf.add(bulb);
      });

      // 4 Bar Stools in Front of Cafeteria
      [-1.55, -1.08, -0.62, -0.15].forEach(sx => {
        const stool = new THREE.Group();
        const leg = new THREE.Mesh(new THREE.CylinderGeometry(0.03, 0.16, 0.75, 10), materials.blackMetal);
        leg.position.y = 0.38;
        stool.add(leg);
        const seat = new THREE.Mesh(new THREE.CylinderGeometry(0.19, 0.19, 0.07, 14), materials.leatherBrown);
        seat.position.y = 0.78;
        stool.add(seat);
        stool.position.set(sx, 0.25, -0.05);
        gf.add(stool);
      });

      // Two Round Bistro Cafe Tables with Chairs in Front of Cafe
      [[1.5, 1.3], [1.5, 2.8]].forEach(([bx, bz]) => {
        const top = new THREE.Mesh(new THREE.CylinderGeometry(0.45, 0.45, 0.05, 18), materials.deskTop);
        top.position.set(bx, 0.98, bz);
        gf.add(top);
        const base = new THREE.Mesh(new THREE.CylinderGeometry(0.04, 0.22, 0.72, 12), materials.blackMetal);
        base.position.set(bx, 0.61, bz);
        gf.add(base);
        gf.add(createOfficeChair(bx - 0.55, 0.26, bz, Math.PI / 2));
        gf.add(createOfficeChair(bx + 0.55, 0.26, bz, -Math.PI / 2));
      });

      // =========================================================
      // 3. RECEPTION & PING-PONG LOUNGE (Front Center: Z = 2.0 to 4.1)
      // =========================================================
      // Slatted Feature Divider Wall with IBTKAR Sign
      gf.add(makeBox(0.18, 2.1, 1.8, materials.woodSlat, -1.3, 1.3, 3.1));
      gf.add(makeBox(0.22, 0.52, 1.25, materials.logoWood, -1.28, 1.55, 3.1));

      // Front Reception Desk
      gf.add(makeBox(1.4, 1.02, 0.55, materials.woodSlat, -2.4, 0.76, 3.5));
      gf.add(makeBox(1.44, 0.06, 0.6, materials.wallCream, -2.4, 1.29, 3.5));
      gf.add(makeBox(0.95, 0.36, 0.05, materials.logoRed, -2.4, 0.78, 3.8));

      // Ping-Pong Table (Center Front)
      gf.add(makeBox(1.55, 0.06, 0.95, materials.pingPongBlue, -0.1, 0.98, 2.9));
      gf.add(makeBox(1.57, 0.07, 0.02, materials.wallCream, -0.1, 0.985, 2.9)); // Center line
      gf.add(makeBox(0.02, 0.14, 0.98, materials.wallCream, -0.1, 1.06, 2.9));  // Net
      gf.add(makeBox(0.06, 0.72, 0.06, materials.blackMetal, -0.7, 0.6, 2.5));
      gf.add(makeBox(0.06, 0.72, 0.06, materials.blackMetal, 0.5, 0.6, 2.5));
      gf.add(makeBox(0.06, 0.72, 0.06, materials.blackMetal, -0.7, 0.6, 3.3));
      gf.add(makeBox(0.06, 0.72, 0.06, materials.blackMetal, 0.5, 0.6, 3.3));

      // =========================================================
      // 4. STAFF WORKSPACE — 12 WORKSTATIONS (Right: X = 2.4 to 6.1)
      // =========================================================
      // Two Double-Sided Bench Islands (Island 1 at Z = -0.35, Island 2 at Z = 1.95)
      // Each island has 3 stations facing front + 3 stations facing back = 12 Staff Desks total!
      [-0.35, 1.95].forEach(islandZ => {
        // Main Shared Wooden Desktop (3.6m wide x 1.35m deep)
        gf.add(makeBox(3.65, 0.06, 1.36, materials.deskTop, 4.25, 0.98, islandZ));
        // Red Acoustic Center Privacy Divider
        gf.add(makeBox(3.6, 0.34, 0.04, materials.brandRed, 4.25, 1.18, islandZ));
        // Black Steel Frame Legs
        [-1.75, 0, 1.75].forEach(lx => {
          gf.add(makeBox(0.06, 0.72, 1.3, materials.blackMetal, 4.25 + lx, 0.61, islandZ));
        });

        // 3 Stations on North Side + 3 Stations on South Side
        [-1.18, 0, 1.18].forEach(dx => {
          const sx = 4.25 + dx;

          // --- North Side Workstation (Facing -Z) ---
          gf.add(makeBox(0.36, 0.66, 0.48, materials.blackMetal, sx + 0.35, 0.59, islandZ - 0.38)); // Under-desk drawer
          gf.add(makeBox(0.48, 0.28, 0.03, materials.screenGlow, sx - 0.08, 1.24, islandZ - 0.22)); // Monitor 1
          gf.add(makeBox(0.38, 0.24, 0.03, materials.screenGlow, sx + 0.36, 1.22, islandZ - 0.24)); // Monitor 2
          gf.add(makeBox(0.36, 0.02, 0.14, materials.blackMetal, sx, 1.02, islandZ - 0.45));        // Keyboard
          gf.add(createOfficeChair(sx, 0.26, islandZ - 0.92, 0));

          // --- South Side Workstation (Facing +Z) ---
          gf.add(makeBox(0.36, 0.66, 0.48, materials.blackMetal, sx - 0.35, 0.59, islandZ + 0.38)); // Under-desk drawer
          gf.add(makeBox(0.48, 0.28, 0.03, materials.screenGlow, sx + 0.08, 1.24, islandZ + 0.22)); // Monitor 1
          gf.add(makeBox(0.38, 0.24, 0.03, materials.screenGlow, sx - 0.36, 1.22, islandZ + 0.24)); // Monitor 2
          gf.add(makeBox(0.36, 0.02, 0.14, materials.blackMetal, sx, 1.02, islandZ + 0.45));        // Keyboard
          gf.add(createOfficeChair(sx, 0.26, islandZ + 0.92, Math.PI));
        });
      });

      // Decorative Indoor Plants across Ground Floor
      gf.add(createPlant(-1.85, 0.25, 2.3, 1.05));
      gf.add(createPlant(0.85, 0.25, 3.6, 1.0));
      gf.add(createPlant(2.1, 0.25, 3.5, 1.1));
      gf.add(createPlant(6.0, 0.25, 3.6, 1.1));

      scene.add(gf);
    }

    /**
     * Build Upper Floor Interiors (Y = 3.25m):
     * 1. Chairman's Executive Office (Left)
     * 2. Glass Meeting Room (Center-Left)
     * 3. Corridor & Storage Cabinet (Center)
     * 4. Workshop / Makerspace with Pegboard & 3D Printer (Right)
     */
    function buildUpperFloorInteriors() {
      const uf = new THREE.Group();
      uf.name = 'UpperFloorInteriors';
      const floorY = 3.25;

      // =========================================================
      // 1. CHAIRMAN'S EXECUTIVE OFFICE (X = -6.3 to -3.2)
      // =========================================================
      // Slatted Wood Back Wall & IBTKAR Sign
      uf.add(makeBox(3.0, 2.75, 0.12, materials.woodSlat, -4.75, floorY + 1.38, -3.98));
      uf.add(makeBox(1.5, 0.48, 0.08, materials.logoWood, -4.75, floorY + 2.05, -3.88));

      // White Area Rug
      uf.add(makeBox(2.4, 0.02, 2.6, materials.wallCream, -4.75, floorY + 0.01, -1.6));

      // Classic Mahogany Executive Desk & Leather Chair
      uf.add(makeBox(1.55, 0.76, 0.75, materials.darkWood, -4.75, floorY + 0.38, -2.35));
      uf.add(makeBox(1.62, 0.06, 0.82, materials.leatherBrown, -4.75, floorY + 0.77, -2.35));
      uf.add(createOfficeChair(-4.75, floorY, -3.05, 0));

      // Two Facing Lounge Sofas & Coffee Table
      uf.add(makeBox(0.65, 0.42, 1.25, materials.fabricGrey, -5.65, floorY + 0.21, -0.85));
      uf.add(makeBox(0.16, 0.75, 1.25, materials.fabricGrey, -5.9, floorY + 0.38, -0.85));
      uf.add(makeBox(0.65, 0.42, 1.25, materials.fabricGrey, -3.85, floorY + 0.21, -0.85));
      uf.add(makeBox(0.16, 0.75, 1.25, materials.fabricGrey, -3.6, floorY + 0.38, -0.85));
      uf.add(makeBox(0.55, 0.38, 0.85, materials.darkWood, -4.75, floorY + 0.19, -0.85));

      uf.add(createPlant(-6.0, floorY, 2.6, 1.1));

      // =========================================================
      // 2. GLASS MEETING ROOM (X = -3.0 to -0.2)
      // =========================================================
      uf.add(makeBox(1.3, 0.42, 0.06, materials.logoRed, -1.6, floorY + 2.05, -3.98));
      // Oval/Rectangular Conference Table & 6 Chairs
      uf.add(makeBox(1.2, 0.06, 2.3, materials.deskTop, -1.6, floorY + 0.76, -1.7));
      uf.add(makeBox(0.5, 0.72, 1.6, materials.blackMetal, -1.6, floorY + 0.37, -1.7));
      [-2.4, -1.7, -1.0].forEach(mz => {
        uf.add(createOfficeChair(-2.35, floorY, mz, Math.PI / 2));
        uf.add(createOfficeChair(-0.85, floorY, mz, -Math.PI / 2));
      });

      // =========================================================
      // 3. UPPER HALLWAY & STORAGE (X = 0.0 to 1.55)
      // =========================================================
      uf.add(makeBox(0.95, 1.95, 0.55, materials.blackMetal, 0.65, floorY + 0.98, -3.65));

      // =========================================================
      // 4. WORKSHOP / MAKERSPACE (X = 1.75 to 6.3)
      // =========================================================
      // Back Wall Tool Pegboard
      uf.add(makeBox(3.4, 1.45, 0.08, materials.pegboard, 4.1, floorY + 1.85, -3.98));

      // Back Wall Workbench & 3D Printer
      uf.add(makeBox(3.8, 0.82, 0.68, materials.deskTop, 4.1, floorY + 0.41, -3.62));
      // 3D Printer Frame on Right Workbench
      uf.add(makeBox(0.45, 0.52, 0.45, materials.blackMetal, 5.5, floorY + 1.08, -3.55));
      uf.add(makeBox(0.32, 0.36, 0.32, materials.glass, 5.5, floorY + 1.08, -3.55));

      // Center Heavy Timber Carpentry / Prototyping Table
      uf.add(makeBox(2.1, 0.1, 1.05, materials.woodSlat, 3.85, floorY + 0.84, -1.65));
      [[-0.85, -0.4], [0.85, -0.4], [-0.85, 0.4], [0.85, 0.4]].forEach(([lx, lz]) => {
        uf.add(makeBox(0.12, 0.8, 0.12, materials.darkWood, 3.85 + lx, floorY + 0.4, -1.65 + lz));
      });

      scene.add(uf);
    }


  // ===================== إضافات برنامج المكتب =====================
  const ROOM_LABELS = [
    { key: 'cafe', text: '☕ الكافيتيريا', pos: new THREE.Vector3(-0.85, 2.75, -0.65) },
    { key: 'showroom', text: '🎨 الجاليري والشوروم', pos: new THREE.Vector3(-4.3, 2.75, -0.8) },
    { key: 'workspace', text: '💻 مكاتب الفريق', pos: new THREE.Vector3(4.25, 2.1, 0.8) },
    { key: 'reception', text: '🏓 الاستقبال', pos: new THREE.Vector3(-0.6, 2.0, 3.0) },
    { key: 'chairman', text: '👔 مكتب المدير', pos: new THREE.Vector3(-4.75, 5.6, -1.8) },
    { key: 'meeting', text: '🤝 غرفة الاجتماعات', pos: new THREE.Vector3(-1.6, 5.6, -1.8) },
    { key: 'workshop', text: '🛠️ الورشة', pos: new THREE.Vector3(4.0, 5.6, -1.8) },
  ];
  const GROUND_Y = 0.27;
  const UPPER_Y = 3.25;
  // المناطق اللي ينفع الشخصيات تقف فيها (أرضيات الدورين)
  const FLOORS = [
    { y: UPPER_Y, x1: -6.4, x2: 0.15, z1: -4.0, z2: 3.3 },  // الدور التاني شمال: المدير والاجتماعات
    { y: UPPER_Y, x1: 1.7, x2: 6.4, z1: -4.0, z2: 1.1 },    // الدور التاني يمين: الورشة
    { y: GROUND_Y, x1: -6.3, x2: 6.3, z1: -4.0, z2: 4.1 },  // الدور الأرضي كله
  ];
  const PERSON_H = 1.15; // طول نص الجسم بالمتر تقريبًا

  let host = null;
  let labelBox = null;
  let roomEls = [];
  let running = false;
  let started = false;
  const tracked = new Map(); // id -> { el, cur: Vector3, target: Vector3 }
  const extras = new Map();  // id -> { el, pos }  (زي زرار البار)
  let onTick = null;

  // مقاس الكانفاس محفوظ (بيتحدث لما الشباك يتغير بس) علشان ما نقراش الـ layout كل فريم
  const vp = { w: 1, h: 1 };
  function measure() { vp.w = host.clientWidth || 1; vp.h = host.clientHeight || 1; return vp; }
  function size() { return vp; }

  // بنرسم بس لما حاجة تتغير (الكاميرا، حد ماشي، الإضاءة، المقاس)، مش ٦٠ مرة في الثانية على الفاضي
  let dirty = true;
  let lastFrame = 0;
  const FRAME_MS = 1000 / 30;
  function invalidate() { dirty = true; }

  function start(container, opts = {}) {
    host = container;
    if (started) { resume(); return; }
    started = true;
    scene = new THREE.Scene();
    scene.background = new THREE.Color(0x161922);
    scene.fog = new THREE.FogExp2(0x161922, 0.014);
    const { w, h } = measure();
    camera = new THREE.PerspectiveCamera(42, w / h, 0.15, 140);
    camera.position.copy(ROOM_VIEWS.overview.pos);
    renderer = new THREE.WebGLRenderer({ antialias: (window.devicePixelRatio || 1) < 1.5 });
    renderer.setPixelRatio(1);
    renderer.setSize(w, h);
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = THREE.PCFShadowMap;
    // المبنى ثابت، فالظل بيتحسب مرة واحدة بس (ولما الإضاءة تتغير)
    renderer.shadowMap.autoUpdate = false;
    renderer.shadowMap.needsUpdate = true;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.08;
    renderer.domElement.className = 'office3d-canvas';
    host.prepend(renderer.domElement);

    controls = new THREE.OrbitControls(camera, renderer.domElement);
    controls.target.copy(ROOM_VIEWS.overview.target);
    controls.enableDamping = true;
    controls.dampingFactor = 0.06;
    controls.rotateSpeed = 0.75;
    controls.zoomSpeed = 1.15;
    controls.panSpeed = 0.85;
    controls.minDistance = 0.8;
    controls.maxDistance = 42.0;
    controls.maxPolarAngle = Math.PI / 2 - 0.03;
    controls.addEventListener('start', () => { cameraTransition.active = false; });
    controls.addEventListener('change', invalidate);

    initMaterials();
    setupLighting();
    buildEnvironment();
    buildArchitecture();
    buildGroundFloorInteriors();
    buildUpperFloorInteriors();
    if (opts.day) setDay(true);

    labelBox = document.createElement('div');
    labelBox.className = 'room-labels';
    host.appendChild(labelBox);
    roomEls = ROOM_LABELS.map((r) => {
      const b = document.createElement('button');
      b.className = 'room-label';
      b.textContent = r.text;
      b.addEventListener('click', () => focus(r.key));
      labelBox.appendChild(b);
      return { el: b, pos: r.pos };
    });

    new ResizeObserver(() => {
      if (!host) return;
      const s = measure();
      camera.aspect = s.w / s.h;
      camera.updateProjectionMatrix();
      renderer.setSize(s.w, s.h);
      invalidate();
    }).observe(host);
    resume();
  }

  function resume() { if (running) return; running = true; clock.getDelta(); if (host) measure(); invalidate(); loop(); }
  function stop() { running = false; }

  function setDay(day) { if (isNightMode === !!day) toggleLighting(); }

  function focus(key) {
    const v = ROOM_VIEWS[key];
    if (!v) return;
    cameraTransition.targetPos.copy(v.pos);
    cameraTransition.targetLookAt.copy(v.target);
    cameraTransition.active = true;
    invalidate();
  }

  // من مكان في المبنى لمكان على الشاشة (بكسل جوه الكونتينر)
  function project(v) {
    const p = v.clone().project(camera);
    const { w, h } = size();
    return { x: (p.x * 0.5 + 0.5) * w, y: (-p.y * 0.5 + 0.5) * h, visible: p.z < 1 && p.z > -1 };
  }

  // من مكان الماوس للأرضية اللي تحته (الدور التاني الأول لو الماوس عليه)
  const ray = new THREE.Raycaster();
  function floorAt(clientX, clientY) {
    const r = renderer.domElement.getBoundingClientRect();
    const ndc = new THREE.Vector2(((clientX - r.left) / r.width) * 2 - 1, -((clientY - r.top) / r.height) * 2 + 1);
    ray.setFromCamera(ndc, camera);
    let best = null;
    for (const f of FLOORS) {
      const plane = new THREE.Plane(new THREE.Vector3(0, 1, 0), -f.y);
      const hit = new THREE.Vector3();
      if (!ray.ray.intersectPlane(plane, hit)) continue;
      if (hit.x < f.x1 || hit.x > f.x2 || hit.z < f.z1 || hit.z > f.z2) continue;
      const d = hit.distanceTo(camera.position);
      if (!best || d < best.d) best = { d, p: hit };
    }
    return best ? { x: +best.p.x.toFixed(2), y: +best.p.y.toFixed(2), z: +best.p.z.toFixed(2) } : null;
  }

  // الشخصيات: عنصر HTML بنحركه فوق الكانفاس
  function track(id, el, pos, { instant = true } = {}) {
    const v = new THREE.Vector3(pos.x, pos.y, pos.z);
    const t = tracked.get(id);
    invalidate();
    if (t) { t.el = el; t.target.copy(v); if (instant) t.cur.copy(v); return; }
    tracked.set(id, { el, cur: v.clone(), target: v });
  }
  function moveTo(id, pos, instant = false) {
    const t = tracked.get(id);
    if (!t) return;
    t.target.set(pos.x, pos.y, pos.z);
    if (instant) t.cur.copy(t.target);
    invalidate();
  }
  function where(id) { const t = tracked.get(id); return t ? { x: t.target.x, y: t.target.y, z: t.target.z } : null; }
  function untrackAll() { tracked.clear(); extras.clear(); }
  function pin(id, el, pos) { extras.set(id, { el, pos: new THREE.Vector3(pos.x, pos.y, pos.z) }); invalidate(); }

  // بنكتب في الـ style بس لو القيمة اتغيرت فعلًا
  function put(el, key, val) {
    const c = el._o3 || (el._o3 = {});
    if (c[key] === val) return;
    c[key] = val;
    if (key.startsWith('--')) el.style.setProperty(key, val); else el.style[key] = val;
  }

  const tmpTop = new THREE.Vector3();
  function placeAll(delta) {
    const { w, h } = vp;
    let moving = false;
    for (const [, t] of tracked) {
      // المشي: بيتحرك ناحية المكان الجديد بسرعة ثابتة تقريبًا
      const d = t.cur.distanceTo(t.target);
      if (d > 0.001) {
        moving = true;
        const step = Math.min(d, Math.max(1.6 * delta, d * (1 - Math.exp(-2.2 * delta))));
        t.cur.lerp(t.target, step / d);
        // لو بيطلع أو ينزل دور، يطلع على طول (السلم)
        if (Math.abs(t.cur.y - t.target.y) > 0.01 && Math.hypot(t.cur.x - t.target.x, t.cur.z - t.target.z) < 0.6) t.cur.y = t.target.y;
      }
      const foot = project(t.cur);
      tmpTop.copy(t.cur); tmpTop.y += PERSON_H;
      const top = project(tmpTop);
      const px = Math.max(8, foot.y - top.y);
      put(t.el, 'left', `${foot.x.toFixed(1)}px`);
      put(t.el, 'top', `${foot.y.toFixed(1)}px`);
      put(t.el, '--h', `${((px / h) * 100).toFixed(2)}%`);
      put(t.el, 'zIndex', String(Math.round(1000 - t.cur.distanceTo(camera.position) * 20)));
      put(t.el, 'display', foot.visible ? '' : 'none');
      const nr = foot.x > w * 0.78;
      const nl = foot.x < w * 0.18;
      if (t._nr !== nr) { t._nr = nr; t.el.classList.toggle('near-right', nr); }
      if (t._nl !== nl) { t._nl = nl; t.el.classList.toggle('near-left', nl); }
    }
    for (const [, x] of extras) {
      const p = project(x.pos);
      put(x.el, 'left', `${p.x.toFixed(1)}px`);
      put(x.el, 'top', `${p.y.toFixed(1)}px`);
      put(x.el, 'display', p.visible ? '' : 'none');
    }
    for (const r of roomEls) {
      const p = project(r.pos);
      put(r.el, 'left', `${p.x.toFixed(1)}px`);
      put(r.el, 'top', `${p.y.toFixed(1)}px`);
      put(r.el, 'display', p.visible ? '' : 'none');
    }
    return moving;
  }

  const clock = new THREE.Clock();
  function loop(now = performance.now()) {
    if (!running) return;
    requestAnimationFrame(loop);
    if (now - lastFrame < FRAME_MS) return;
    const delta = Math.min(clock.getDelta(), 0.1);
    lastFrame = now;
    if (cameraTransition.active) {
      const a = 1 - Math.exp(-4.2 * delta);
      camera.position.lerp(cameraTransition.targetPos, a);
      controls.target.lerp(cameraTransition.targetLookAt, a);
      if (camera.position.distanceTo(cameraTransition.targetPos) < 0.04 && controls.target.distanceTo(cameraTransition.targetLookAt) < 0.04) cameraTransition.active = false;
      dirty = true;
    }
    controls.update(); // بيبعت change لو الكاميرا لسه بتتحرك (damping)
    if (onTick) { onTick(delta); dirty = true; }
    if (!dirty) return;
    dirty = false;
    renderer.render(scene, camera);
    if (placeAll(delta)) dirty = true;
  }

  window.Office3D = {
    start, stop, resume, focus, setDay, invalidate, project, floorAt, track, moveTo, where, untrackAll, pin,
    ROOMS: ROOM_LABELS.map((r) => ({ key: r.key, text: r.text })),
    GROUND_Y, UPPER_Y,
    set onTick(fn) { onTick = fn; },
    get controls() { return controls; },
  };
})();
