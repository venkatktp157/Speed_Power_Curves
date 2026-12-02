speed-power-extrapolator/
├── backend/
│   ├── engine.py          # Your pure Python math & Plotly figure builder
│   ├── main.py            # FastAPI REST endpoints (/api/calculate, /api/calibrate)
│   └── requirements.txt   # Python dependencies
└── frontend/
    ├── package.json
    ├── vite.config.js
    ├── index.html
    └── src/
        ├── App.jsx        # React UI, Sidebar, Editable Table, Dual Plotly Charts
        └── main.jsx