'use client';

import { useEffect, useRef, useState } from 'react';
import * as stylex from '@stylexjs/stylex';
import * as THREE from 'three';
import { geoEquirectangular, geoPath } from 'd3-geo';
import { feature, mesh } from 'topojson-client';
import type { GeometryCollection, Topology } from 'topojson-specification';
import world from 'world-atlas/countries-110m.json';
import { auth } from '@/styles/tokens.stylex';
import type { Place } from '@/types/post';
import { CITY_OPTIONS, cityCoordinates } from '@/utils/citySearch';

type CityGlobeProps = {
  // the city being explored: marked, and where the globe starts turned to
  current: Place | null;
  // the search's results, brighter than the rest
  matches: Place[];
  // the result picked in the list, the globe turns to it
  active: Place | null;
  onPick: (place: Place) => void;
};

type GlobeCity = {
  place: Place;
  label: string;
  // on the globe, before it's turned
  position: THREE.Vector3;
};

function placeKey({ country, city }: Place) {
  return `${country}|${city}`;
}

const DEG = Math.PI / 180;

// where a latitude and longitude are on a globe of this radius, before it's turned: 0, 0 faces the camera (+z),
// north is up (+y)
function toVector(lat: number, lng: number, radius: number) {
  return new THREE.Vector3(
    radius * Math.cos(lat * DEG) * Math.sin(lng * DEG),
    radius * Math.sin(lat * DEG),
    radius * Math.cos(lat * DEG) * Math.cos(lng * DEG),
  );
}

// a little above the surface, so the land doesn't cover the dots
const DOT_RADIUS = 1.006;

const CITIES: GlobeCity[] = CITY_OPTIONS.flatMap((option) => {
  const coordinates = cityCoordinates(option);
  if (!coordinates) {
    return [];
  }
  return [
    {
      place: { country: option.country, city: option.city },
      label: option.label,
      position: toVector(coordinates[0], coordinates[1], DOT_RADIUS),
    },
  ];
});

// a city's latitude and longitude in degrees, back from its place on the globe
function latLngOf(index: number) {
  const { x, y, z } = CITIES[index].position;
  return { lat: Math.asin(y / DOT_RADIUS) / DEG, lng: Math.atan2(x, z) / DEG };
}

// only the top half of the globe shows, its center on the bottom edge. turning to a city puts it this many
// degrees above the center, up in the half that shows, not on the edge
const FOCUS_LIFT = 18;

// the latitude to face so a city at this latitude sits in the half that shows
function focusLatitude(lat: number) {
  return Math.max(lat - FOCUS_LIFT, -80);
}

const CITY_INDEX = new Map(CITIES.map((city, index) => [placeKey(city.place), index]));

// the auth tokens' values and a few of their own: webgl and the canvas the surface is drawn on can't read css
// variables
const COLORS = {
  ocean: '#000000',
  land: '#1a1816',
  border: '#35312c',
  // the plain cities' halo, a warm city light; their core is near white
  dot: new THREE.Color('#ffc98f'),
  glow: new THREE.Color('#e8a37c'),
};

// how near the camera comes and how far it goes, in globe radii from the center
const MIN_DISTANCE = 1.6;
const MAX_DISTANCE = 4.2;
const START_DISTANCE = 2.4;
// degrees a second while nobody's touched it
const SPIN_SPEED = 4;
const TWEEN_MS = 900;
// after a drag lets go the globe keeps sliding, slowing by this time constant (ms), until it's slower than
// STOP_SPEED (degrees a ms). a flick faster than MAX_FLING is held to it
const FRICTION_MS = 400;
const STOP_SPEED = 0.002;
const MAX_FLING = 1.2;
// a drag that paused this long (ms) before letting go doesn't slide
const FLING_WINDOW_MS = 80;
// how far from a dot a click still picks it, in css pixels
const HIT_RADIUS = { mouse: 14, touch: 24 };

// the countries flat (equirectangular, 2:1), to wrap around the sphere: the left edge is longitude -180, the top
// is the north pole
function drawSurface() {
  const width = 4096;
  const height = 2048;
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const context = canvas.getContext('2d');
  if (!context) {
    return canvas;
  }
  const projection = geoEquirectangular()
    .scale(width / (2 * Math.PI))
    .translate([width / 2, height / 2]);
  const path = geoPath(projection, context);
  const topology = world as unknown as Topology<{ countries: GeometryCollection }>;

  context.fillStyle = COLORS.ocean;
  context.fillRect(0, 0, width, height);

  context.beginPath();
  path(feature(topology, topology.objects.countries));
  context.fillStyle = COLORS.land;
  context.fill();

  // between two countries only, not along the coasts. thin: a hairline once the map wraps the globe
  context.beginPath();
  path(mesh(topology, topology.objects.countries, (a, b) => a !== b));
  context.strokeStyle = COLORS.border;
  context.lineWidth = 1;
  context.stroke();
  return canvas;
}

// the cities as city lights, the same size in pixels however near the camera is: a small bright core in a soft
// halo. the explored, matched, active and hovered ones are bigger and brighter. they fade and shrink toward the
// globe's edge, so the edge doesn't crowd and the globe reads round
const DOT_VERTEX = `
  attribute vec3 aColor;
  attribute float aSize;
  attribute float aAlpha;
  uniform float uPixelRatio;
  varying vec3 vColor;
  varying float vAlpha;
  void main() {
    vec4 worldPosition = modelMatrix * vec4(position, 1.0);
    // the globe is at the origin: 1 facing the camera, 0 side on at the edge
    float facing = dot(normalize(worldPosition.xyz), normalize(cameraPosition - worldPosition.xyz));
    float edge = smoothstep(0.05, 0.55, facing);
    vColor = aColor;
    vAlpha = aAlpha * edge;
    gl_PointSize = aSize * uPixelRatio * (0.55 + 0.45 * edge);
    gl_Position = projectionMatrix * viewMatrix * worldPosition;
  }
`;
const DOT_FRAGMENT = `
  varying vec3 vColor;
  varying float vAlpha;
  void main() {
    // 0 at the center, 1 at the rim
    float d = length(gl_PointCoord - 0.5) * 2.0;
    if (d > 1.0) discard;
    float core = smoothstep(0.34, 0.14, d);
    float halo = pow(1.0 - d, 2.2) * 0.5;
    vec3 color = mix(vColor, vec3(1.0, 0.98, 0.94), core * 0.75);
    gl_FragColor = vec4(color, vAlpha * max(core, halo));
  }
`;

// the haze around the edge: a bigger sphere seen from inside, brightest where it's side on
const GLOW_VERTEX = `
  varying vec3 vNormal;
  void main() {
    vNormal = normalize(normalMatrix * normal);
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }
`;
const GLOW_FRAGMENT = `
  uniform vec3 uColor;
  varying vec3 vNormal;
  void main() {
    float intensity = pow(clamp(0.72 - dot(vNormal, vec3(0.0, 0.0, 1.0)), 0.0, 1.0), 3.0);
    // faint: just enough to mark the edge against the black
    gl_FragColor = vec4(uColor, intensity * 0.2);
  }
`;

// only loaded in the browser (CitySearch's dynamic import), so there's a document
function supportsWebGL() {
  try {
    return Boolean(document.createElement('canvas').getContext('webgl2'));
  } catch {
    return false;
  }
}

function easeInOut(t: number) {
  return t < 0.5 ? 4 * t * t * t : 1 - (-2 * t + 2) ** 3 / 2;
}

// -180 to 180
function wrapLongitude(lng: number) {
  return ((((lng + 180) % 360) + 360) % 360) - 180;
}

// a three.js earth with a dot for each city of the list. it turns slowly until it's touched, turns by dragging,
// zooms with the wheel or a pinch, and a click or tap on a dot picks that city. what it shows (the explored city,
// the results, the active one) comes from the search, which stays the way to pick with a keyboard
export default function CityGlobe({ current, matches, active, onPick }: CityGlobeProps) {
  const containerRef = useRef<HTMLDivElement>(null);
  const labelRef = useRef<HTMLDivElement>(null);
  // no webgl: the search's list is still there
  const [unsupported] = useState(() => !supportsWebGL());

  // the props as strings, so an effect runs when they change and not on each render of the search
  const currentKey = current ? placeKey(current) : '';
  const matchKeys = matches.map(placeKey).join('\n');
  const activeKey = active ? placeKey(active) : '';

  // what the scene reads each frame: the latest props, written by the effects below
  const highlight = useRef({ currentKey, matchKeys, activeKey });
  const onPickRef = useRef(onPick);
  useEffect(() => {
    onPickRef.current = onPick;
  }, [onPick]);
  useEffect(() => {
    highlight.current = { currentKey, matchKeys, activeKey };
  }, [currentKey, matchKeys, activeKey]);

  useEffect(() => {
    const container = containerRef.current;
    const label = labelRef.current;
    if (!container || !label || unsupported) {
      return;
    }

    let renderer: THREE.WebGLRenderer;
    try {
      renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true });
    } catch {
      // webgl there but failing: an empty box, the list still works
      return;
    }
    const pixelRatio = Math.min(window.devicePixelRatio, 2);
    renderer.setPixelRatio(pixelRatio);
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    const canvas = renderer.domElement;
    canvas.style.display = 'block';
    canvas.style.width = '100%';
    canvas.style.height = '100%';
    // the globe takes the drags and pinches, not the page
    canvas.style.touchAction = 'none';
    canvas.style.cursor = 'grab';
    canvas.setAttribute('aria-hidden', 'true');
    container.prepend(canvas);

    const scene = new THREE.Scene();
    const camera = new THREE.PerspectiveCamera(35, 1, 0.1, 100);
    camera.position.set(0, 0, START_DISTANCE);

    // lit from the upper left of the view whichever way the globe is turned, the light follows the camera
    scene.add(new THREE.AmbientLight(0xffffff, 1.4));
    const sun = new THREE.DirectionalLight(0xffffff, 1.8);
    sun.position.set(-3, 2, 4);
    scene.add(sun);

    // turned so the point being looked at faces the camera. the cities and the surface turn with it
    const globe = new THREE.Group();
    scene.add(globe);

    const texture = new THREE.CanvasTexture(drawSurface());
    texture.colorSpace = THREE.SRGBColorSpace;
    texture.anisotropy = renderer.capabilities.getMaxAnisotropy();
    const sphereGeometry = new THREE.SphereGeometry(1, 96, 64);
    const sphereMaterial = new THREE.MeshStandardMaterial({ map: texture, roughness: 1, metalness: 0 });
    const sphere = new THREE.Mesh(sphereGeometry, sphereMaterial);
    // three's sphere starts its texture at -x, toVector puts longitude -180 at -z
    sphere.rotation.y = -Math.PI / 2;
    globe.add(sphere);

    const glowGeometry = new THREE.SphereGeometry(1.03, 64, 48);
    const glowMaterial = new THREE.ShaderMaterial({
      vertexShader: GLOW_VERTEX,
      fragmentShader: GLOW_FRAGMENT,
      uniforms: { uColor: { value: COLORS.glow } },
      side: THREE.BackSide,
      blending: THREE.AdditiveBlending,
      transparent: true,
      depthWrite: false,
    });
    scene.add(new THREE.Mesh(glowGeometry, glowMaterial));

    const dotGeometry = new THREE.BufferGeometry();
    dotGeometry.setAttribute(
      'position',
      new THREE.BufferAttribute(new Float32Array(CITIES.flatMap((city) => city.position.toArray())), 3),
    );
    const dotColors = new THREE.BufferAttribute(new Float32Array(CITIES.length * 3), 3);
    const dotSizes = new THREE.BufferAttribute(new Float32Array(CITIES.length), 1);
    const dotAlphas = new THREE.BufferAttribute(new Float32Array(CITIES.length), 1);
    dotGeometry.setAttribute('aColor', dotColors);
    dotGeometry.setAttribute('aSize', dotSizes);
    dotGeometry.setAttribute('aAlpha', dotAlphas);
    const dotMaterial = new THREE.ShaderMaterial({
      vertexShader: DOT_VERTEX,
      fragmentShader: DOT_FRAGMENT,
      uniforms: { uPixelRatio: { value: pixelRatio } },
      transparent: true,
      depthWrite: false,
    });
    const dots = new THREE.Points(dotGeometry, dotMaterial);
    globe.add(dots);

    const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    // what the camera looks at, in degrees, and how far it is. it starts at the explored city
    const startIndex = CITY_INDEX.get(highlight.current.currentKey);
    const view = {
      ...(startIndex === undefined
        ? { lat: focusLatitude(45), lng: 10 }
        : { ...latLngOf(startIndex), lat: focusLatitude(latLngOf(startIndex).lat) }),
      distance: START_DISTANCE,
    };
    let spinning = !reducedMotion;
    let tween: { fromLat: number; fromLng: number; toLat: number; toLng: number; startedAt: number } | null =
      null;
    // degrees a ms the drag was moving, and whether it's still sliding after letting go
    const velocity = { lng: 0, lat: 0 };
    let coasting = false;
    let hovered = -1;
    let drawn = '';
    let size = { width: 0, height: 0 };
    let dirty = true;

    const turnTo = (index: number) => {
      const { lng } = latLngOf(index);
      const lat = focusLatitude(latLngOf(index).lat);
      spinning = false;
      coasting = false;
      if (reducedMotion) {
        view.lat = lat;
        view.lng = lng;
        dirty = true;
        return;
      }
      tween = { fromLat: view.lat, fromLng: view.lng, toLat: lat, toLng: lng, startedAt: performance.now() };
    };

    // each dot's look from what's explored, matched, active and hovered
    const paintDots = () => {
      const { currentKey: current, matchKeys: matched, activeKey: activeOne } = highlight.current;
      const matchSet = new Set(matched ? matched.split('\n') : []);
      const searching = matchSet.size > 0;
      const zoom = START_DISTANCE / view.distance;
      CITIES.forEach((city, index) => {
        const key = placeKey(city.place);
        const isCurrent = key === current;
        const isMatch = matchSet.has(key);
        const isActive = key === activeOne || index === hovered;
        const highlighted = isCurrent || isMatch || isActive;
        // the point holds the halo too, so it's bigger than its core looks
        const base = isActive ? 24 : isCurrent ? 21 : isMatch ? 18 : 12;
        dotColors.setXYZ(index, COLORS.dot.r, COLORS.dot.g, COLORS.dot.b);
        dotSizes.setX(index, base * Math.min(Math.max(zoom, 1), 1.6));
        // while searching the rest step back
        dotAlphas.setX(index, highlighted ? 1 : searching ? 0.35 : 0.95);
      });
      dotColors.needsUpdate = true;
      dotSizes.needsUpdate = true;
      dotAlphas.needsUpdate = true;
    };

    // a city's place on the screen in css pixels, null when it's on the far side
    const screenPoint = (index: number) => {
      const world = CITIES[index].position.clone().applyMatrix4(globe.matrixWorld);
      // facing the camera: on the near half, seen from where the camera is
      if (world.dot(camera.position.clone().sub(world)) <= 0) {
        return null;
      }
      const projected = world.project(camera);
      return {
        x: ((projected.x + 1) / 2) * size.width,
        y: ((1 - projected.y) / 2) * size.height,
      };
    };

    const cityAt = (x: number, y: number, radius: number) => {
      let nearest = -1;
      let nearestDistance = radius;
      for (let index = 0; index < CITIES.length; index++) {
        const point = screenPoint(index);
        if (!point) continue;
        const distance = Math.hypot(point.x - x, point.y - y);
        if (distance < nearestDistance) {
          nearest = index;
          nearestDistance = distance;
        }
      }
      return nearest;
    };

    // the name over the hovered city, else the active result. the explored city has none, its dot is enough
    const placeLabel = () => {
      const { activeKey: activeOne } = highlight.current;
      const index = hovered >= 0 ? hovered : (CITY_INDEX.get(activeOne) ?? -1);
      const point = index >= 0 ? screenPoint(index) : null;
      if (!point) {
        label.style.opacity = '0';
        return;
      }
      label.textContent = CITIES[index].label;
      label.style.opacity = '1';
      label.style.transform = `translate(${point.x}px, ${point.y}px) translate(-50%, calc(-100% - 12px))`;
    };

    const resize = () => {
      const width = container.clientWidth;
      const height = container.clientHeight;
      if (!width || !height) return;
      size = { width, height };
      renderer.setSize(width, height, false);
      // framed as if the box were twice as tall, the globe in its middle, and only the top half drawn: the box
      // shows the upper half of the globe
      const fullHeight = height * 2;
      camera.aspect = width / fullHeight;
      // a narrow box keeps the whole width of the globe in view
      camera.fov =
        width < fullHeight ? (2 * Math.atan(Math.tan(17.5 * DEG) * (fullHeight / width))) / DEG : 35;
      camera.setViewOffset(width, fullHeight, 0, 0, width, height);
      camera.updateProjectionMatrix();
      dirty = true;
    };
    const resizeObserver = new ResizeObserver(resize);
    resizeObserver.observe(container);
    resize();

    let last = performance.now();
    renderer.setAnimationLoop((now) => {
      const elapsed = Math.min(now - last, 100);
      last = now;

      // the props changed: turn to the newly active result
      const key = `${highlight.current.currentKey}#${highlight.current.matchKeys}#${highlight.current.activeKey}`;
      if (key !== drawn) {
        const previousActive = drawn.split('#')[2] ?? '';
        drawn = key;
        const activeIndex = CITY_INDEX.get(highlight.current.activeKey);
        if (activeIndex !== undefined && highlight.current.activeKey !== previousActive) {
          turnTo(activeIndex);
        }
        dirty = true;
      }

      if (tween) {
        const t = Math.min((now - tween.startedAt) / TWEEN_MS, 1);
        const eased = easeInOut(t);
        // the short way round
        const deltaLng = wrapLongitude(tween.toLng - tween.fromLng);
        view.lat = tween.fromLat + (tween.toLat - tween.fromLat) * eased;
        view.lng = wrapLongitude(tween.fromLng + deltaLng * eased);
        if (t === 1) tween = null;
        dirty = true;
      } else if (coasting) {
        view.lng = wrapLongitude(view.lng + velocity.lng * elapsed);
        const lat = view.lat + velocity.lat * elapsed;
        view.lat = THREE.MathUtils.clamp(lat, -80, 80);
        // against the pole: only the sideways slide goes on
        if (view.lat !== lat) velocity.lat = 0;
        const decay = Math.exp(-elapsed / FRICTION_MS);
        velocity.lng *= decay;
        velocity.lat *= decay;
        if (Math.hypot(velocity.lng, velocity.lat) < STOP_SPEED) coasting = false;
        dirty = true;
      } else if (spinning) {
        view.lng = wrapLongitude(view.lng + (SPIN_SPEED * elapsed) / 1000);
        dirty = true;
      }

      if (!dirty) return;
      dirty = false;
      globe.rotation.set(view.lat * DEG, -view.lng * DEG, 0);
      camera.position.set(0, 0, view.distance);
      camera.updateMatrixWorld();
      globe.updateMatrixWorld();
      paintDots();
      renderer.render(scene, camera);
      placeLabel();
    });

    // the pointers down on the globe, two for a pinch
    const pointers = new Map<number, { x: number; y: number }>();
    let pressed: { x: number; y: number; moved: boolean; type: string } | null = null;
    let pinchDistance = 0;
    // when the drag last moved, to tell a flick from a drag that stopped before letting go
    let lastMoveAt = 0;

    const local = (event: PointerEvent) => {
      const rect = canvas.getBoundingClientRect();
      return { x: event.clientX - rect.left, y: event.clientY - rect.top };
    };

    // degrees the globe turns for a pixel dragged: its radius on screen is a radian
    const degreesPerPixel = () => {
      // the framing is twice the box's height (see resize)
      const radiusPixels = size.height / Math.tan((camera.fov * DEG) / 2) / Math.sqrt(view.distance ** 2 - 1);
      return 1 / radiusPixels / DEG;
    };

    const onPointerDown = (event: PointerEvent) => {
      canvas.setPointerCapture(event.pointerId);
      const point = local(event);
      pointers.set(event.pointerId, point);
      spinning = false;
      tween = null;
      // catching it stops the slide
      coasting = false;
      velocity.lng = 0;
      velocity.lat = 0;
      lastMoveAt = event.timeStamp;
      if (pointers.size === 1) {
        pressed = { ...point, moved: false, type: event.pointerType };
        canvas.style.cursor = 'grabbing';
      } else if (pointers.size === 2) {
        const [a, b] = [...pointers.values()];
        pinchDistance = Math.hypot(a.x - b.x, a.y - b.y);
        // a pinch isn't a tap
        if (pressed) pressed.moved = true;
      }
    };

    const onPointerMove = (event: PointerEvent) => {
      const point = local(event);
      const previous = pointers.get(event.pointerId);
      if (!previous) {
        // hovering: the dot under the mouse lights up and shows its name
        const index = cityAt(point.x, point.y, HIT_RADIUS.mouse);
        if (index !== hovered) {
          hovered = index;
          canvas.style.cursor = index >= 0 ? 'pointer' : 'grab';
          dirty = true;
        }
        return;
      }
      pointers.set(event.pointerId, point);
      if (pointers.size === 2) {
        const [a, b] = [...pointers.values()];
        const distance = Math.hypot(a.x - b.x, a.y - b.y);
        if (pinchDistance > 0) {
          view.distance = THREE.MathUtils.clamp(
            view.distance * (pinchDistance / distance),
            MIN_DISTANCE,
            MAX_DISTANCE,
          );
        }
        pinchDistance = distance;
        dirty = true;
        return;
      }
      if (!pressed) return;
      if (!pressed.moved && Math.hypot(point.x - pressed.x, point.y - pressed.y) > 4) {
        pressed.moved = true;
        hovered = -1;
      }
      if (pressed.moved) {
        const step = degreesPerPixel();
        const deltaLng = -(point.x - previous.x) * step;
        const deltaLat = (point.y - previous.y) * step;
        view.lng = wrapLongitude(view.lng + deltaLng);
        view.lat = THREE.MathUtils.clamp(view.lat + deltaLat, -80, 80);
        // smoothed, so one jittery event doesn't decide the slide
        const dt = Math.max(event.timeStamp - lastMoveAt, 1);
        velocity.lng = velocity.lng * 0.2 + (deltaLng / dt) * 0.8;
        velocity.lat = velocity.lat * 0.2 + (deltaLat / dt) * 0.8;
        lastMoveAt = event.timeStamp;
        dirty = true;
      }
    };

    const onPointerUp = (event: PointerEvent) => {
      if (!pointers.delete(event.pointerId)) return;
      if (pointers.size === 0) {
        if (pressed && !pressed.moved) {
          const point = local(event);
          const index = cityAt(
            point.x,
            point.y,
            pressed.type === 'mouse' ? HIT_RADIUS.mouse : HIT_RADIUS.touch,
          );
          if (index >= 0) {
            onPickRef.current(CITIES[index].place);
          }
        } else if (pressed && !reducedMotion && event.timeStamp - lastMoveAt < FLING_WINDOW_MS) {
          // let go while moving: it slides on
          const speed = Math.hypot(velocity.lng, velocity.lat);
          if (speed > MAX_FLING) {
            velocity.lng *= MAX_FLING / speed;
            velocity.lat *= MAX_FLING / speed;
          }
          coasting = speed > STOP_SPEED;
        }
        pressed = null;
        canvas.style.cursor = hovered >= 0 ? 'pointer' : 'grab';
      }
    };

    const onPointerLeave = () => {
      if (hovered >= 0 && pointers.size === 0) {
        hovered = -1;
        dirty = true;
      }
    };

    // not passive, so the page doesn't scroll while zooming
    const onWheel = (event: WheelEvent) => {
      event.preventDefault();
      spinning = false;
      view.distance = THREE.MathUtils.clamp(
        view.distance * Math.exp(event.deltaY * 0.0015),
        MIN_DISTANCE,
        MAX_DISTANCE,
      );
      dirty = true;
    };

    canvas.addEventListener('pointerdown', onPointerDown);
    canvas.addEventListener('pointermove', onPointerMove);
    canvas.addEventListener('pointerup', onPointerUp);
    canvas.addEventListener('pointercancel', onPointerUp);
    canvas.addEventListener('pointerleave', onPointerLeave);
    canvas.addEventListener('wheel', onWheel, { passive: false });

    return () => {
      renderer.setAnimationLoop(null);
      resizeObserver.disconnect();
      canvas.removeEventListener('pointerdown', onPointerDown);
      canvas.removeEventListener('pointermove', onPointerMove);
      canvas.removeEventListener('pointerup', onPointerUp);
      canvas.removeEventListener('pointercancel', onPointerUp);
      canvas.removeEventListener('pointerleave', onPointerLeave);
      canvas.removeEventListener('wheel', onWheel);
      sphereGeometry.dispose();
      sphereMaterial.dispose();
      texture.dispose();
      glowGeometry.dispose();
      glowMaterial.dispose();
      dotGeometry.dispose();
      dotMaterial.dispose();
      renderer.dispose();
      canvas.remove();
    };
  }, [unsupported]);

  if (unsupported) {
    return <p {...stylex.props(styles.unsupported)}>This browser can&apos;t show the globe.</p>;
  }

  return (
    <div ref={containerRef} {...stylex.props(styles.globe)}>
      <div ref={labelRef} aria-hidden="true" {...stylex.props(styles.label)} />
    </div>
  );
}

const styles = stylex.create({
  // twice as wide as tall, the top half of the globe, and not taller than a phone has room for under the search
  globe: {
    position: 'relative',
    width: '100%',
    aspectRatio: '2',
    maxHeight: 'min(260px, 40vh)',
    overflow: 'hidden',
    userSelect: 'none',
  },
  // placed over its dot each frame, above it
  label: {
    position: 'absolute',
    top: 0,
    left: 0,
    paddingBlock: '4px',
    paddingInline: '10px',
    borderRadius: '999px',
    backgroundColor: 'rgba(21, 20, 19, 0.85)',
    color: auth.text,
    fontSize: '13px',
    fontWeight: 600,
    whiteSpace: 'nowrap',
    pointerEvents: 'none',
    opacity: 0,
    transition: 'opacity 120ms ease',
  },
  unsupported: {
    paddingBlock: '24px',
    textAlign: 'center',
    fontSize: '14px',
    color: auth.muted,
  },
});
