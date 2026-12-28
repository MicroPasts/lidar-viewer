import React from 'react';
import { createRoot } from 'react-dom/client';
import { LidarViewer } from './components/LidarViewer';
import tailwindStyles from './styles/tailwind.css?inline';
import maplibreStyles from 'maplibre-gl/dist/maplibre-gl.css?inline';

let sharedStyleSheet = null;
const COMBINED_STYLES = `${tailwindStyles}\n${maplibreStyles}`;

function injectStylesIntoShadowRoot(shadowRoot) {
  if (
    typeof CSSStyleSheet !== 'undefined' &&
    'adoptedStyleSheets' in shadowRoot &&
    typeof shadowRoot.adoptedStyleSheets !== 'undefined'
  ) {
    if (!sharedStyleSheet) {
      sharedStyleSheet = new CSSStyleSheet();
      sharedStyleSheet.replaceSync(COMBINED_STYLES);
    }
    shadowRoot.adoptedStyleSheets = [sharedStyleSheet];
  } else {
    const style = document.createElement('style');
    style.textContent = COMBINED_STYLES;
    shadowRoot.appendChild(style);
  }
}

export class MicroPastsLidarViewerElement extends HTMLElement {
  static get observedAttributes() {
    return [
      'src',
      'theme',
      'colour-mode',
      'point-budget',
      'show-metadata',
      'show-profile',
      'show-map',
      'show-grid',
      'show-grid-labels',
      'show-monument-labels',
    ];
  }

  constructor() {
    super();
    this._shadow = this.attachShadow({ mode: 'open' });
    this._mountPoint = null;
    this._root = null;
    this._props = {
      src: '',
      theme: 'dark',
      colourMode: 'elevation',
      pointBudget: 2000000,
      showMetadata: false,
      showProfile: false,
      showMap: false,
      showGrid: false,
      showGridLabels: true,
      showMonumentLabels: true,
    };
  }

  connectedCallback() {
    if (!this._mountPoint) {
      injectStylesIntoShadowRoot(this._shadow);
      this._mountPoint = document.createElement('div');
      this._mountPoint.style.width = '100%';
      this._mountPoint.style.height = '100%';
      this._mountPoint.style.display = 'block';
      this._shadow.appendChild(this._mountPoint);
    }

    this._syncFromAttributes();

    if (!this._root) {
      this._root = createRoot(this._mountPoint);
    }
    this._render();
  }

  disconnectedCallback() {
    queueMicrotask(() => {
      if (!this.isConnected && this._root && typeof window !== 'undefined') {
        this._root.unmount();
        this._root = null;
      }
    });
  }

  attributeChangedCallback(name, oldValue, newValue) {
    if (oldValue === newValue) return;
    this._syncAttrToProp(name, newValue);
    this._render();
  }

  _syncFromAttributes() {
    for (const attr of MicroPastsLidarViewerElement.observedAttributes) {
      if (this.hasAttribute(attr)) {
        this._syncAttrToProp(attr, this.getAttribute(attr));
      }
    }
  }

  _syncAttrToProp(name, value) {
    switch (name) {
      case 'src':
        this._props.src = value || '';
        break;
      case 'theme':
        this._props.theme = value || 'dark';
        break;
      case 'colour-mode':
        this._props.colourMode = value || 'elevation';
        break;
      case 'point-budget': {
        const num = Number(value);
        this._props.pointBudget = Number.isFinite(num) && num > 0 ? num : 2000000;
        break;
      }
      case 'show-metadata':
        this._props.showMetadata = value === 'true' || value === '';
        break;
      case 'show-profile':
        this._props.showProfile = value === 'true' || value === '';
        break;
      case 'show-map':
        this._props.showMap = value === 'true' || value === '';
        break;
      case 'show-grid':
        this._props.showGrid = value === 'true' || value === '';
        break;
      case 'show-grid-labels':
        this._props.showGridLabels = value !== 'false';
        break;
      case 'show-monument-labels':
        this._props.showMonumentLabels = value !== 'false';
        break;
      default:
        break;
    }
  }

  // Reactive JavaScript properties
  get src() {
    return this._props.src;
  }
  set src(val) {
    this._props.src = val || '';
    if (val) this.setAttribute('src', val);
    else this.removeAttribute('src');
    this._render();
  }

  get theme() {
    return this._props.theme;
  }
  set theme(val) {
    this._props.theme = val || 'dark';
    this.setAttribute('theme', this._props.theme);
    this._render();
  }

  get colourMode() {
    return this._props.colourMode;
  }
  set colourMode(val) {
    this._props.colourMode = val || 'elevation';
    this.setAttribute('colour-mode', this._props.colourMode);
    this._render();
  }

  get pointBudget() {
    return this._props.pointBudget;
  }
  set pointBudget(val) {
    const num = Number(val);
    this._props.pointBudget = Number.isFinite(num) && num > 0 ? num : 2000000;
    this.setAttribute('point-budget', String(this._props.pointBudget));
    this._render();
  }

  get showMetadata() {
    return this._props.showMetadata;
  }
  set showMetadata(val) {
    this._props.showMetadata = Boolean(val);
    this.setAttribute('show-metadata', String(this._props.showMetadata));
    this._render();
  }

  get showProfile() {
    return this._props.showProfile;
  }
  set showProfile(val) {
    this._props.showProfile = Boolean(val);
    this.setAttribute('show-profile', String(this._props.showProfile));
    this._render();
  }

  get showMap() {
    return this._props.showMap;
  }
  set showMap(val) {
    this._props.showMap = Boolean(val);
    this.setAttribute('show-map', String(this._props.showMap));
    this._render();
  }

  get showGrid() {
    return this._props.showGrid;
  }
  set showGrid(val) {
    this._props.showGrid = Boolean(val);
    this.setAttribute('show-grid', String(this._props.showGrid));
    this._render();
  }

  get showGridLabels() {
    return this._props.showGridLabels;
  }
  set showGridLabels(val) {
    this._props.showGridLabels = Boolean(val);
    this.setAttribute('show-grid-labels', String(this._props.showGridLabels));
    this._render();
  }

  get showMonumentLabels() {
    return this._props.showMonumentLabels;
  }
  set showMonumentLabels(val) {
    this._props.showMonumentLabels = Boolean(val);
    this.setAttribute('show-monument-labels', String(this._props.showMonumentLabels));
    this._render();
  }

  _emit(eventName, detail) {
    this.dispatchEvent(
      new CustomEvent(eventName, {
        detail,
        bubbles: true,
        composed: true,
      })
    );
  }

  _render() {
    if (!this._root) return;
    this._root.render(
      React.createElement(LidarViewer, {
        src: this._props.src,
        theme: this._props.theme,
        colourMode: this._props.colourMode,
        pointBudget: this._props.pointBudget,
        showMetadata: this._props.showMetadata,
        showProfile: this._props.showProfile,
        showMap: this._props.showMap,
        showGrid: this._props.showGrid,
        showGridLabels: this._props.showGridLabels,
        showMonumentLabels: this._props.showMonumentLabels,
        onLidarLoaded: (detail) => this._emit('lidar-loaded', detail),
        onCameraChange: (detail) => this._emit('camera-change', detail),
        onFilterChange: (detail) => this._emit('filter-change', detail),
        onProfileChange: (detail) => this._emit('profile-change', detail),
        onLidarError: (detail) => this._emit('lidar-error', detail),
      })
    );
  }
}

export function registerLidarViewer(tagName = 'micropasts-lidar-viewer') {
  if (typeof customElements !== 'undefined' && !customElements.get(tagName)) {
    customElements.define(tagName, MicroPastsLidarViewerElement);
  }
}

registerLidarViewer();
