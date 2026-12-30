import React, { useState, useEffect, useRef, useCallback } from "react";
import { useAuth } from "@/context/auth";
import {
  ReactFlow,
  Background,
  Controls,
  useNodesState,
  MiniMap,
  Panel,
} from "@xyflow/react";
import "../index.css";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import {
  ChevronUp,
  Code2,
  FileText,
  Globe2,
  Image,
  LayoutGrid,
  PanelTop,
  StickyNote,
} from "lucide-react";
import { Input } from "@/components/ui/input";
import {
  Field,
  FieldDescription,
  FieldLabel,
} from "@/components/ui/field";
import GalaxyComponent from "@/components/GalaxyComponent"; 
import AssetComponent from "@/components/AssetComponent";
import ContextMenu from "@/components/ContextMenu";
import BrowserTab from "@/components/BrowserTab";
import { browserTabsUrl, browserTabTitleForUrl } from "@/lib/browser-tabs";

const BOARD_WIDTH = 5000;
const BOARD_HEIGHT = 3000;
const DEFAULT_BROWSER_TAB_SIZE = { width: 440, height: 440 };
const BOARD_BOUNDS = [
  [0, 0],
  [BOARD_WIDTH, BOARD_HEIGHT],
];

const nodeTypes = {
  galaxy: GalaxyComponent,
  asset: AssetComponent,
  browserTab: BrowserTab,
};

const MORE_TOOLS = [
  { label: "Browser Tab", icon: PanelTop, size: "square" },
  { label: "Quick Note", icon: StickyNote, size: "wide" },
  { label: "Web Link", icon: Globe2, size: "wide" },
  { label: "Image", icon: Image, size: "tall" },
  { label: "Embed", icon: Code2, size: "square" },
  { label: "Board Section", icon: LayoutGrid, size: "wide" },
  { label: "Document", icon: FileText, size: "square" },
];

function Boards() {
  const { token, authFetch } = useAuth();
  const [board, setBoard] = useState(null);
  const [boardOptions, setBoardOptions] = useState([]);
  const [selectedBoardId, setSelectedBoardId] = useState("");
  const [nodes, setNodes, onNodesChange] = useNodesState([]);
  const [assetDialogOpen, setAssetDialogOpen] = useState(false);
  const [galaxyDialogOpen, setGalaxyDialogOpen] = useState(false);
  const [browserTabDialogOpen, setBrowserTabDialogOpen] = useState(false);
  const [moreOpen, setMoreOpen] = useState(false);
  const [assetError, setAssetError] = useState("");
  const [galaxyError, setGalaxyError] = useState("");
  const [browserTabError, setBrowserTabError] = useState("");
  const [isUploadingAsset, setIsUploadingAsset] = useState(false);
  const [isAddingGalaxy, setIsAddingGalaxy] = useState(false);
  const [isAddingBrowserTab, setIsAddingBrowserTab] = useState(false);
  const [rightClickMenu, setRightClickMenu] = useState();

  const ref = useRef(null)
  const moreMenuRef = useRef(null);
  const flowInstanceRef = useRef(null);
  const selectedBoardIdRef = useRef("");
  const boardLoadRequestRef = useRef(0);

  const getBrowserTabDefaultSize = (galaxyId = null, galaxies = board?.galaxies) => {
    const galaxy = galaxyId && galaxies?.find(
      (item) => String(item.id) === String(galaxyId)
    );
    if (!galaxy) return DEFAULT_BROWSER_TAB_SIZE;

    return {
      width: Math.max(
        300,
        Math.min(DEFAULT_BROWSER_TAB_SIZE.width, Number(galaxy.width) - 32)
      ),
      height: Math.max(
        240,
        Math.min(DEFAULT_BROWSER_TAB_SIZE.height, Number(galaxy.height) - 80)
      ),
    };
  };

  const onNodeContextMenu = useCallback(
    (event, node) => {
      event.preventDefault();
      const pane = ref.current.getBoundingClientRect();
      setRightClickMenu({
        id: node.id,
        top: event.clientY < pane.height - 200 ? event.clientY : undefined,
        left: event.clientX < pane.width - 200 ? event.clientX : undefined,
        right: event.clientX >= pane.width - 200 ? pane.width - event.clientX : undefined,
        bottom: event.clientY >= pane.height - 200 ? pane.height - event.clientY : undefined,
        category: node?.data.nodeCategory,
        label: node?.data.label
      });
    },
    [setRightClickMenu],
  );

  const handleGalaxyResize = async (galaxyId, params) => {
    if (!token) return;

    try {
      const response = await authFetch(
        `http://127.0.0.1:8000/api/workspace/board/galaxy/${galaxyId}/`,
        {
          method: "PATCH",
          headers: {
            "Content-Type": "application/json",
          },
          body: JSON.stringify({
            x_position: Math.round(params.x),
            y_position: Math.round(params.y),
            width: Math.round(params.width),
            height: Math.round(params.height),
          }),
        }
      );

      if (!response.ok) {
        throw new Error(`Failed to save dimensions (${response.status})`);
      }
    } catch (error) {
      console.error("Resize Update Error:", error);
    }
  };

  const handleNodeDelete = async ({ id, category, label }) =>{
    if(!token) return;
    if (category === "browserTab") {
      try {
        await deleteBrowserTab(id);
      } catch (error) {
        console.error("Browser tab delete error:", error);
      }
      return;
    }

    let url = "";
    if(category === "asset"){
      url=`http://127.0.0.1:8000/api/workspace/board/galaxy/asset/${id}/`;
    }else{
      url=`http://127.0.0.1:8000/api/workspace/board/galaxy/${id}/`;
    }
    try{
      const response = await authFetch(
        url,
        {
          method: "DELETE",
          headers: {
            "Content-Type": "application/json",
          },
        }
      );
      if(response.ok){
        if(category==="asset"){
          setNodes((nds)=>nds.filter((n) => n.id !== id))
        }else if(category=="galaxy"){
          setNodes((nds)=>nds.filter((n) => n.id !== id && n.parentId !== id))
          setBoard((prev) => prev ? { ...prev, galaxies: prev.galaxies.filter((g) => String(g.id) !== id) } : prev)
        }
        
        console.log("Deleted: ",label)
      }
      if(!response.ok){
        throw new Error(`Failed to delete node (${response.status})`);
      }
    }catch(error){
      console.error("Asset delete error: ", error);
    }
  }

  const handleBrowserTabResize = async (browserTabId, params) => {
    if (!token) return;

    const dimensions = {
      x_position: Math.round(params.x),
      y_position: Math.round(params.y),
      width: Math.round(params.width),
      height: Math.round(params.height),
    };

    try {
      const response = await authFetch(
        browserTabsUrl(browserTabId),
        {
          method: "PATCH",
          headers: {
            "Content-Type": "application/json",
          },
          body: JSON.stringify(dimensions),
        }
      );

      if (!response.ok) {
        throw new Error(`Failed to save browser tab dimensions (${response.status})`);
      }
      setNodes((currentNodes) => currentNodes.map((node) => (
        node.id === String(browserTabId)
          ? {
              ...node,
              position: {
                x: dimensions.x_position,
                y: dimensions.y_position,
              },
              style: {
                ...node.style,
                width: dimensions.width,
                height: dimensions.height,
              },
              data: {
                ...node.data,
                width: dimensions.width,
                height: dimensions.height,
              },
            }
          : node
      )));
    } catch (error) {
      console.error("Browser tab resize update error:", error);
    }
  };

  const handleBrowserTabDefaultResize = async (browserTabId, params) => {
    if (!token) throw new Error("You must be signed in to resize this tab.");
    const dimensions = {
      width: Math.round(params.width),
      height: Math.round(params.height),
      def_height: Math.round(params.defaultHeight),
      def_width: Math.round(params.defaultWidth),
    };
    if (dimensions.width!=dimensions.def_width || dimensions.height!=dimensions.def_height){
      const response = await authFetch(
        browserTabsUrl(browserTabId),
        {
          method: "PATCH",
          headers: {
            "Content-Type": "application/json",
          },
          body: JSON.stringify({
            width: dimensions.def_width,
            height: dimensions.def_height,
          }),
        }
      );

      if (!response.ok) {
        throw new Error(`Failed to save browser tab dimensions (${response.status})`);
      }
      setNodes((currentNodes) => currentNodes.map((node) => (
        node.id === String(browserTabId)
          ? {
              ...node,
              width: dimensions.def_width,
              height: dimensions.def_height,
              style: {
                ...node.style,
                width: dimensions.def_width,
                height: dimensions.def_height,
              },
              data: {
                ...node.data,
                width: dimensions.def_width,
                height: dimensions.def_height,
              },
            }
          : node
      )));
    }
    
  };

  const deleteBrowserTab = async (browserTabId) => {
    if (!token) throw new Error("You must be signed in to delete this tab.");

    const response = await authFetch(
      browserTabsUrl(browserTabId),
      { method: "DELETE" }
    );
    if (!response.ok) {
      throw new Error(`Failed to delete browser tab (${response.status})`);
    }

    setNodes((currentNodes) =>
      currentNodes.filter((node) => node.id !== String(browserTabId))
    );
    setBoard((currentBoard) => currentBoard ? {
      ...currentBoard,
      browsertabs: (currentBoard.browsertabs || []).filter(
        (tab) => String(tab.id) !== String(browserTabId)
      ),
      galaxies: (currentBoard.galaxies || []).map((galaxy) => ({
        ...galaxy,
        browsertabs: (galaxy.browsertabs || []).filter(
          (tab) => String(tab.id) !== String(browserTabId)
        ),
      })),
    } : currentBoard);
  };

  const handleBrowserTabNavigate = async (browserTabId, nextUrl) => {
    if (!token) throw new Error("You must be signed in to open a website preview.");
    const title = browserTabTitleForUrl(nextUrl);

    const response = await authFetch(
      browserTabsUrl(browserTabId),
      {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ url: nextUrl, title }),
      }
    );
    const result = await response.json();
    if (!response.ok) {
      const message = result.errors?.url?.[0] || `Failed to load preview (${response.status})`;
      throw new Error(message);
    }

    const updatedTab = result.data;
    setNodes((currentNodes) => currentNodes.map((node) => (
      node.id === String(browserTabId)
        ? {
            ...node,
            data: {
              ...node.data,
              label: updatedTab.title,
              url: updatedTab.url,
            },
          }
        : node
    )));
    return updatedTab;
  };

  const handleBrowserTabMoveToGalaxy = async (browserTabId, galaxyId) => {
    if (!token) throw new Error("You must be signed in to move this tab.");
    const targetGalaxy = board?.galaxies?.find(
      (galaxy) => String(galaxy.id) === String(galaxyId)
    );

    const response = await authFetch(
      browserTabsUrl(browserTabId),
      {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          galaxy: galaxyId,
          x_position: 20,
          y_position: 56,
        }),
      }
    );
    const result = await response.json();
    if (!response.ok) {
      throw new Error(
        result.errors?.galaxy?.[0]
          || `Failed to move browser tab (${response.status})`
      );
    }

    const updatedTab = result.data;
    setNodes((currentNodes) => currentNodes.map((node) => (
      node.id === String(browserTabId)
        ? {
            ...node,
            parentId: String(galaxyId),
            extent: "parent",
            position: {
              x: Number(updatedTab.x_position),
              y: Number(updatedTab.y_position),
            },
            data: {
              ...node.data,
              galaxyId,
              galaxyWidth: targetGalaxy?.width ?? node.data?.galaxyWidth,
              galaxyHeight: targetGalaxy?.height ?? node.data?.galaxyHeight,
            },
          }
        : node
    )));
    setBoard((currentBoard) => currentBoard ? {
      ...currentBoard,
      browsertabs: (currentBoard.browsertabs || []).filter(
        (tab) => String(tab.id) !== String(browserTabId)
      ),
      galaxies: (currentBoard.galaxies || []).map((galaxy) => ({
        ...galaxy,
        browsertabs: (galaxy.browsertabs || []).filter(
          (tab) => String(tab.id) !== String(browserTabId)
        ).concat(
          String(galaxy.id) === String(galaxyId) ? [updatedTab] : []
        ),
      })),
    } : currentBoard);
  };

  const handleBrowserTabMoveToBoard = async (browserTabId) => {
    if (!token) throw new Error("You must be signed in to move this tab.");

    const currentNode = nodes.find((node) => node.id === String(browserTabId));
    if (!currentNode) throw new Error("Browser tab could not be found.");
    const openPlacement = findOpenBrowserTabPlacement({
      width: Number(currentNode.style?.width) || DEFAULT_BROWSER_TAB_SIZE.width,
      height: Number(currentNode.style?.height) || DEFAULT_BROWSER_TAB_SIZE.height,
    }, String(browserTabId));
    if (!openPlacement) {
      throw new Error("No open area is available on the board for this tab.");
    }

    const response = await authFetch(
      browserTabsUrl(browserTabId),
      {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          galaxy: null,
          x_position: openPlacement.position.x,
          y_position: openPlacement.position.y,
          width: openPlacement.size.width,
          height: openPlacement.size.height,
        }),
      }
    );
    const result = await response.json();
    if (!response.ok) {
      throw new Error(
        result.errors?.galaxy?.[0]
          || `Failed to move browser tab (${response.status})`
      );
    }

    const updatedTab = result.data;
    setNodes((currentNodes) => currentNodes.map((node) => {
      if (node.id !== String(browserTabId)) return node;
      return {
        ...node,
        parentId: undefined,
        extent: undefined,
        position: openPlacement.position,
        style: {
          ...node.style,
          width: openPlacement.size.width,
          height: openPlacement.size.height,
        },
        data: {
          ...node.data,
          galaxyId: null,
          galaxyWidth: null,
          galaxyHeight: null,
          width: openPlacement.size.width,
          height: openPlacement.size.height,
        },
      };
    }));
    setBoard((currentBoard) => currentBoard ? {
      ...currentBoard,
      browsertabs: (currentBoard.browsertabs || []).concat(updatedTab),
      galaxies: (currentBoard.galaxies || []).map((galaxy) => ({
        ...galaxy,
        browsertabs: (galaxy.browsertabs || []).filter(
          (tab) => String(tab.id) !== String(browserTabId)
        ),
      })),
    } : currentBoard);
  };

  const handleAssetResize = async (assetId, params) => {
    if (!token) return;

    try {
      const response = await authFetch(
        `http://127.0.0.1:8000/api/workspace/board/galaxy/asset/${assetId}/`,
        {
          method: "PATCH",
          headers: {
            "Content-Type": "application/json",
          },
          body: JSON.stringify({
            x_position: Math.round(params.x),
            y_position: Math.round(params.y),
            width: Math.round(params.width),
            height: Math.round(params.height),
          }),
        }
      );

      if (!response.ok) {
        throw new Error(`Failed to save asset dimensions (${response.status})`);
      }
    } catch (error) {
      console.error("Asset Resize Update Error:", error);
    }
  };

  const mapBoardNodes = ({galaxiesList = [], browserTabsList = []}) => {
    const flowNodes = [];

    galaxiesList.forEach((galaxy) => {
      const width = Number(galaxy.width) || 500;
      const height = Number(galaxy.height) || 500;
      const rawX = Number(galaxy.x_position) || 0;
      const rawY = Number(galaxy.y_position) || 0;
      const clampedX = Math.min(Math.max(rawX, 0), BOARD_WIDTH - width);
      const clampedY = Math.min(Math.max(rawY, 0), BOARD_HEIGHT - height);

      flowNodes.push({
        id: String(galaxy.id),
        type: "galaxy",
        position: {
          x: clampedX,
          y: clampedY,
        },
        style: {
          width,
          height,
        },
        data: {
          label: galaxy.name,
          nodeCategory: "galaxy",
          onResizeEnd: handleGalaxyResize,
        },
      });

      (galaxy.assets || []).forEach((asset) => {
        flowNodes.push({
          id: String(asset.id),
          type: "asset",
          parentId: String(galaxy.id),
          extent: "parent",
          position: {
            x: Number(asset.x_position ?? 20),
            y: Number(asset.y_position ?? 56),
          },
          style: {
            width: Number(asset.width) || 220,
            height: Number(asset.height) || 180,
          },
          data: {
            label: asset.name,
            file: asset.file,
            uploadedBy: asset.uploaded_by,
            nodeCategory: "asset",
            onResizeEnd: handleAssetResize,
          },
        });
      });
      (galaxy.browsertabs || []).forEach((browsertab)=>{
        flowNodes.push({
          id: String(browsertab.id),
          type: "browserTab",
          parentId: String(galaxy.id),
          extent: "parent",
          position: {
            x: Number(browsertab.x_position ?? 20),
            y: Number(browsertab.y_position ?? 56),
          },
          style: {
            width: Number(browsertab.width) || 420,
            height: Number(browsertab.height) || 320,
          },
          data: {
            label: browsertab.title,
            url: browsertab.url,
            nodeCategory: "browserTab",
            onResizeEnd: handleBrowserTabResize,
            onNavigate: handleBrowserTabNavigate,
            onDelete: deleteBrowserTab,
            onDefaultResize: handleBrowserTabDefaultResize,
            onMoveToGalaxy: handleBrowserTabMoveToGalaxy,
            onMoveToBoard: handleBrowserTabMoveToBoard,
            width: Number(browsertab.width) || DEFAULT_BROWSER_TAB_SIZE.width,
            height: Number(browsertab.height) || DEFAULT_BROWSER_TAB_SIZE.height,
            defaultWidth: Number(
              browsertab.default_width
                ?? getBrowserTabDefaultSize(galaxy.id, galaxiesList).width
            ),
            defaultHeight: Number(
              browsertab.default_height
                ?? getBrowserTabDefaultSize(galaxy.id, galaxiesList).height
            ),
            galaxyId: galaxy.id,
            galaxyWidth: galaxy.width,
            galaxyHeight: galaxy.height,
            galaxies: galaxiesList,
          },
        });
      });
    });


    browserTabsList.forEach((browserTab) => {
      const width = Number(browserTab.width) || 420;
      const height = Number(browserTab.height) || 320;
      const rawX = Number(browserTab.x_position ?? 0);
      const rawY = Number(browserTab.y_position ?? 0);
      const clampedX = Math.min(Math.max(rawX, 0), BOARD_WIDTH - width);
      const clampedY = Math.min(Math.max(rawY, 0), BOARD_HEIGHT - height);

      flowNodes.push({
        id: String(browserTab.id),
        type: "browserTab",
        position: {
          x: clampedX,
          y: clampedY,
        },
        style: {
          width,
          height,
        },
        data: {
          label: browserTab.title,
          url: browserTab.url,
          nodeCategory: "browserTab",
          onResizeEnd: handleBrowserTabResize,
          onNavigate: handleBrowserTabNavigate,
          onDelete: deleteBrowserTab,
          onDefaultResize: handleBrowserTabDefaultResize,
          onMoveToGalaxy: handleBrowserTabMoveToGalaxy,
          onMoveToBoard: handleBrowserTabMoveToBoard,
          width,
          height,
          defaultWidth: Number(browserTab.default_width ?? width),
          defaultHeight: Number(browserTab.default_height ?? height),
          galaxyId: null,
          galaxyWidth: null,
          galaxyHeight: null,
          galaxies: galaxiesList,
        },
      });

    });


    return flowNodes;
  };

  const findOpenGalaxyPosition = (width, height, gap = 30) => {
    const boardObstacles = nodes.filter(
      (node) => node.data?.nodeCategory === "galaxy"
        || (node.data?.nodeCategory === "browserTab" && !node.parentId)
    );

    for (let y = 40; y <= BOARD_HEIGHT - height; y += 50) {
      for (let x = 40; x <= BOARD_WIDTH - width; x += 50) {
        const collides = boardObstacles.some((node) => {
          const defaultSize = node.data?.nodeCategory === "browserTab"
            ? { width: 420, height: 320 }
            : { width: 500, height: 500 };
          const nodeWidth = Number(node.style?.width) || defaultSize.width;
          const nodeHeight = Number(node.style?.height) || defaultSize.height;
          return (
            x < node.position.x + nodeWidth + gap &&
            x + width + gap > node.position.x &&
            y < node.position.y + nodeHeight + gap &&
            y + height + gap > node.position.y
          );
        });

        if (!collides) {
          return { x, y };
        }
      }
    }

    return null;
  };

  const findOpenBrowserTabPosition = (
    width,
    height,
    gap = 12,
    excludedNodeId = null
  ) => {
    const obstacles = nodes.filter(
      (node) => node.id !== excludedNodeId && (
        node.data?.nodeCategory === "galaxy"
          || (node.data?.nodeCategory === "browserTab" && !node.parentId)
      )
    );
    const xCandidates = new Set([40, 0, BOARD_WIDTH - width]);
    const yCandidates = new Set([40, 0, BOARD_HEIGHT - height]);

    obstacles.forEach((node) => {
      const fallbackSize = node.data?.nodeCategory === "browserTab"
        ? { width: 420, height: 320 }
        : { width: 500, height: 500 };
      const nodeWidth = Number(node.style?.width) || fallbackSize.width;
      const nodeHeight = Number(node.style?.height) || fallbackSize.height;
      xCandidates.add(node.position.x + nodeWidth + gap);
      xCandidates.add(node.position.x - width - gap);
      yCandidates.add(node.position.y + nodeHeight + gap);
      yCandidates.add(node.position.y - height - gap);
    });

    const inBounds = (value, max) => value >= 0 && value <= max;
    const xPositions = [...xCandidates]
      .filter((x) => inBounds(x, BOARD_WIDTH - width))
      .sort((a, b) => Math.abs(a - 40) - Math.abs(b - 40));
    const yPositions = [...yCandidates]
      .filter((y) => inBounds(y, BOARD_HEIGHT - height))
      .sort((a, b) => Math.abs(a - 40) - Math.abs(b - 40));

    for (const y of yPositions) {
      for (const x of xPositions) {
        const collides = obstacles.some((node) => {
          const fallbackSize = node.data?.nodeCategory === "browserTab"
            ? { width: 420, height: 320 }
            : { width: 500, height: 500 };
          const nodeWidth = Number(node.style?.width) || fallbackSize.width;
          const nodeHeight = Number(node.style?.height) || fallbackSize.height;
          return (
            x < node.position.x + nodeWidth + gap &&
            x + width > node.position.x - gap &&
            y < node.position.y + nodeHeight + gap &&
            y + height > node.position.y - gap
          );
        });

        if (!collides) return { x, y };
      }
    }

    return null;
  };

  const findOpenBrowserTabPlacement = (preferredSize, excludedNodeId = null) => {
    const minimumWidth = 300;
    const minimumHeight = 240;
    const sizes = [preferredSize];

    for (
      let width = preferredSize.width - 40;
      width > minimumWidth;
      width -= 40
    ) {
      sizes.push({ width, height: preferredSize.height });
    }
    sizes.push({ width: minimumWidth, height: preferredSize.height });

    for (
      let height = preferredSize.height - 32;
      height > minimumHeight;
      height -= 32
    ) {
      sizes.push({ width: preferredSize.width, height });
    }
    sizes.push({ width: preferredSize.width, height: minimumHeight });

    for (let scale = 0.95; scale > 0; scale -= 0.05) {
      sizes.push({
        width: Math.max(minimumWidth, Math.round(preferredSize.width * scale)),
        height: Math.max(minimumHeight, Math.round(preferredSize.height * scale)),
      });
    }
    sizes.push({ width: minimumWidth, height: minimumHeight });

    const checkedSizes = new Set();
    for (const size of sizes) {
      const key = `${size.width}x${size.height}`;
      if (checkedSizes.has(key)) continue;
      checkedSizes.add(key);

      const position = findOpenBrowserTabPosition(
        size.width,
        size.height,
        12,
        excludedNodeId
      );
      if (position) return { position, size };
    }

    return null;
  };

  const getPrimaryBoard = async (boardId = "") => {
    if (!token) return;

    const requestId = ++boardLoadRequestRef.current;
    if (boardId) selectedBoardIdRef.current = String(boardId);

    try {
      const response = await authFetch(
        boardId
          ? `http://127.0.0.1:8000/api/workspace/board/${boardId}/`
          : "http://127.0.0.1:8000/api/workspace/board/"
      );
      if (!response.ok) {
        throw new Error(`Failed to fetch board (${response.status})`);
      }
      const data = await response.json();
      if (requestId !== boardLoadRequestRef.current) return;
      setBoard(data);
      const resolvedBoardId = String(data.id);
      selectedBoardIdRef.current = resolvedBoardId;
      setSelectedBoardId(resolvedBoardId);
      setNodes(
        mapBoardNodes({
          galaxiesList: data.galaxies,
          browserTabsList: data.browsertabs,
        })
      );
      const boardsResponse = await authFetch("http://127.0.0.1:8000/api/workspace/boards/");
      if (!boardsResponse.ok) {
        throw new Error(`Failed to fetch boards (${boardsResponse.status})`);
      }
      const boards = await boardsResponse.json();
      if (requestId !== boardLoadRequestRef.current) return;
      setBoardOptions(boards);
    } catch (error) {
      console.error("Dashboard Fetch Error:", error);
    }
  };

  const handleNodeDragStop = async (event, node) => {
    if (!token) return;

    const category = node.data?.nodeCategory;
    const url = category === "browserTab"
      ? browserTabsUrl(node.id)
      : category === "asset"
        ? `http://127.0.0.1:8000/api/workspace/board/galaxy/asset/${node.id}/`
        : `http://127.0.0.1:8000/api/workspace/board/galaxy/${node.id}/`;

    try {
      const response = await authFetch(url, {
        method: "PATCH",
        headers: {
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          x_position: Math.round(node.position.x),
          y_position: Math.round(node.position.y),
        }),
      });

      if (!response.ok) {
        throw new Error(`Failed to save position (${response.status})`);
      }
    } catch (error) {
      console.error("Position Update Error:", error);
    }
  };

  const uploadAsset = async (formData) => {
    if (!token) return;

    setAssetError("");
    setIsUploadingAsset(true);
    try {
      const targetGalaxyId = formData.get("galaxy");
      const existingAssetsCount = nodes.filter(
        (n) => n.parentId === String(targetGalaxyId)
      ).length;

      const body = new FormData();
      body.append("galaxy", targetGalaxyId);
      body.append("title", formData.get("title"));
      body.append("file", formData.get("file"));
      body.append("x_position", String(20 + (existingAssetsCount % 4) * 24));
      body.append("y_position", String(56 + existingAssetsCount * 28));

      const response = await authFetch(
        "http://127.0.0.1:8000/api/workspace/board/galaxy/asset/",
        {
          method: "POST",
          body,
        }
      );

      if (!response.ok) {
        const data = await response.json();
        throw new Error(JSON.stringify(data.errors || data));
      }

      await getPrimaryBoard(selectedBoardId);
      setAssetDialogOpen(false);
    } catch (error) {
      console.error("Asset upload error:", error);
      setAssetError(error.message || "Asset upload failed.");
    } finally {
      setIsUploadingAsset(false);
    }
  };

  const addNewGalaxy = async (formData) => {
    if (!token) return;

    setGalaxyError("");
    const width = Number(formData.get("width")) || 500;
    const height = Number(formData.get("height")) || 500;
    const openPos = findOpenGalaxyPosition(width, height);

    if (!openPos) {
      setGalaxyError(
        `Not enough open space on the board for a ${width}×${height} galaxy.`
      );
      return;
    }

    setIsAddingGalaxy(true);
    try {
      const response = await authFetch(
        "http://127.0.0.1:8000/api/workspace/board/galaxy/",
        {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
          },
          body: JSON.stringify({
            board: board.id,
            name: formData.get("name"),
            x_position: openPos.x,
            y_position: openPos.y,
            width,
            height,
          }),
        }
      );

      if (!response.ok) {
        const data = await response.json();
        throw new Error(JSON.stringify(data.errors || data));
      }

      await getPrimaryBoard(selectedBoardId);
      setGalaxyDialogOpen(false);
    } catch (error) {
      console.error("Galaxy creation error:", error);
      setGalaxyError(error.message || "Galaxy creation failed.");
    } finally {
      setIsAddingGalaxy(false);
    }
  };

  const createBrowserTab = async (formData) => {
    if (!token || !board) return;

    setBrowserTabError("");
    const galaxyId = formData.get("galaxy") || null;
    const galaxy = board.galaxies?.find(
      (item) => String(item.id) === String(galaxyId)
    );
    const defaultSize = getBrowserTabDefaultSize(galaxyId);
    const openPlacement = galaxy
      ? { position: { x: 20, y: 56 }, size: defaultSize }
      : findOpenBrowserTabPlacement(defaultSize);
    const openPosition = openPlacement?.position;

    setIsAddingBrowserTab(true);
    try {
      if (!openPosition) {
        throw new Error(
          "No open area of at least 300 × 240 px is available on the board."
        );
      }

      const requestBody = {
        board: board.id,
        title: formData.get("title"),
        x_position: openPosition.x,
        y_position: openPosition.y,
        width: openPlacement.size.width,
        height: openPlacement.size.height,
      };
      if (galaxyId) requestBody.galaxy = galaxyId;
      const requestedUrl = formData.get("url")?.trim();
      if (requestedUrl) requestBody.url = requestedUrl;

      const response = await authFetch(
        browserTabsUrl(),
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(requestBody),
        }
      );

      if (!response.ok) {
        const result = await response.json();
        throw new Error(JSON.stringify(result.errors || result));
      }

      await getPrimaryBoard(selectedBoardId);
      setBrowserTabDialogOpen(false);
      setMoreOpen(false);
    } catch (error) {
      console.error("Browser tab creation error:", error);
      setBrowserTabError(error.message || "Browser tab creation failed.");
    } finally {
      setIsAddingBrowserTab(false);
    }
  };

  useEffect(() => {
    getPrimaryBoard(selectedBoardIdRef.current);
  }, [token]);

  useEffect(() => {
    if (!moreOpen) return undefined;

    const closeOnOutsidePointer = (event) => {
      if (!moreMenuRef.current?.contains(event.target)) {
        setMoreOpen(false);
      }
    };
    const closeOnEscape = (event) => {
      if (event.key === "Escape") setMoreOpen(false);
    };

    document.addEventListener("pointerdown", closeOnOutsidePointer, true);
    document.addEventListener("keydown", closeOnEscape);
    return () => {
      document.removeEventListener("pointerdown", closeOnOutsidePointer, true);
      document.removeEventListener("keydown", closeOnEscape);
    };
  }, [moreOpen]);

  return (
    <div ref={ref} className="relative w-screen h-screen bg-slate-50">
      {board && (
        <div className="absolute left-4 top-4 z-10 flex items-center gap-2 rounded-lg border border-slate-200 bg-white/90 px-3 py-1.5 text-sm font-medium text-slate-700 shadow-sm backdrop-blur">
          <span>{board.team || "Personal"} ·</span>
          <select
            aria-label="Choose board"
            className="max-w-52 bg-transparent outline-none"
            value={selectedBoardId}
            onChange={(event) => {
              selectedBoardIdRef.current = event.target.value;
              getPrimaryBoard(event.target.value);
            }}
          >
            {boardOptions.map((option) => (
              <option key={option.id} value={option.id}>
                {option.name || option.board_type}
              </option>
            ))}
          </select>
        </div>
      )}
      <ReactFlow
        onInit={(instance) => {
          flowInstanceRef.current = instance;
        }}
        nodes={nodes}
        nodeTypes={nodeTypes}
        onNodesChange={onNodesChange}
        onNodeDragStop={handleNodeDragStop}
        onPaneClick={() => setRightClickMenu(null)}
        onMoveStart={() => setRightClickMenu(null)}
        onPaneContextMenu={(e) => { e.preventDefault(); setRightClickMenu(null); }}
        onNodeContextMenu={onNodeContextMenu}
        onNodeClick={() => setRightClickMenu(null)}
        nodeExtent={BOARD_BOUNDS}
        translateExtent={BOARD_BOUNDS}
        defaultViewport={{ x: 0, y: 0, zoom: 0.85 }}
        minZoom={0.4}
        maxZoom={1.5}
        proOptions={{ hideAttribution: true }}
      >
        <Background variant="dots" gap={20} size={2} color="#cbd5e1" />
        {rightClickMenu && <ContextMenu 
          {...rightClickMenu}
          
          onClose={() => setRightClickMenu(null)}
          onDelete={handleNodeDelete}  
        />}
        <Controls />
        <Panel className="flex items-center gap-2 rounded-full border border-slate-200 bg-white/90 px-4 py-2 shadow-md backdrop-blur" position="bottom-center">
          <Dialog
            open={galaxyDialogOpen}
            onOpenChange={(open) => {
              setGalaxyDialogOpen(open);
              if (open) setGalaxyError("");
            }}
          >
            <DialogTrigger render={<Button>+ New Galaxy</Button>} />
            <DialogContent>
              <form
                onSubmit={(event) => {
                  event.preventDefault();
                  addNewGalaxy(new FormData(event.currentTarget));
                }}
              >
                <DialogHeader>
                  <DialogTitle>New Galaxy</DialogTitle>
                  <DialogDescription>
                    Add a galaxy to this board.
                  </DialogDescription>
                </DialogHeader>
                <div className="py-4">
                  <Field>
                    <FieldLabel htmlFor="galaxy-name">Galaxy Name</FieldLabel>
                    <Input
                      id="galaxy-name"
                      name="name"
                      type="text"
                      placeholder="Enter a galaxy name"
                      required
                    />
                    <FieldLabel htmlFor="galaxy-width">Width (px)</FieldLabel>
                    <Input
                      id="galaxy-width"
                      name="width"
                      type="number"
                      min="350"
                      max="1600"
                      defaultValue="500"
                      required
                    />
                    <FieldLabel htmlFor="galaxy-height">Height (px)</FieldLabel>
                    <Input
                      id="galaxy-height"
                      name="height"
                      type="number"
                      min="350"
                      max="1200"
                      defaultValue="500"
                      required
                    />
                    {galaxyError && <FieldDescription className="text-red-500">{galaxyError}</FieldDescription>}
                  </Field>
                </div>
                <DialogFooter>
                  <DialogClose render={<Button variant="outline" type="button">Close</Button>} />
                  <Button type="submit" disabled={isAddingGalaxy || !board}>
                    {isAddingGalaxy ? "Adding..." : "Add Galaxy"}
                  </Button>
                </DialogFooter>
              </form>
            </DialogContent>
          </Dialog>

          <Dialog
            open={assetDialogOpen}
            onOpenChange={(open) => {
              setAssetDialogOpen(open);
              if (open) setAssetError("");
            }}
          >
            <DialogTrigger render={<Button variant="outline">Upload Asset</Button>} />
            <DialogContent>
              <form
                onSubmit={(event) => {
                  event.preventDefault();
                  uploadAsset(new FormData(event.currentTarget));
                }}
              >
                <DialogHeader>
                  <DialogTitle>Asset Upload</DialogTitle>
                  <DialogDescription>
                    Fill the inputs below and upload your asset.
                  </DialogDescription>
                </DialogHeader>
                <div className="-mx-4 no-scrollbar max-h-[50vh] overflow-y-auto px-4 py-4">
                  <Field>
                    <FieldLabel htmlFor="asset-name">Asset Name</FieldLabel>
                    <Input
                      id="asset-name"
                      name="title"
                      type="text"
                      placeholder="Enter your asset name"
                      required
                    />
                    <FieldLabel htmlFor="asset-galaxy">Galaxy</FieldLabel>
                    <select
                      id="asset-galaxy"
                      name="galaxy"
                      className="h-8 w-full rounded-lg border border-input bg-transparent px-2.5 text-sm"
                      required
                      disabled={!board?.galaxies?.length}
                    >
                      {board?.galaxies?.map((galaxy) => (
                        <option key={galaxy.id} value={galaxy.id}>{galaxy.name}</option>
                      ))}
                    </select>
                    <FieldLabel htmlFor="asset">Asset file</FieldLabel>
                    <Input id="asset" name="file" type="file" required />
                    <FieldDescription>Select a file to upload.</FieldDescription>
                    {!board?.galaxies?.length && (
                      <FieldDescription>
                        Create a galaxy before uploading an asset.
                      </FieldDescription>
                    )}
                    {assetError && <FieldDescription className="text-red-500">{assetError}</FieldDescription>}
                  </Field>
                </div>
                <DialogFooter>
                  <DialogClose render={<Button variant="outline" type="button">Close</Button>} />
                  <Button type="submit" disabled={isUploadingAsset || !board?.galaxies?.length}>
                    {isUploadingAsset ? "Uploading..." : "Upload Asset"}
                  </Button>
                </DialogFooter>
              </form>
            </DialogContent>
          </Dialog>

          <Dialog
            open={browserTabDialogOpen}
            onOpenChange={(open) => {
              setBrowserTabDialogOpen(open);
              if (open) setBrowserTabError("");
            }}
          >
            <DialogContent>
              <form
                onSubmit={(event) => {
                  event.preventDefault();
                  createBrowserTab(new FormData(event.currentTarget));
                }}
              >
                <DialogHeader>
                  <DialogTitle>Add Browser Tab</DialogTitle>
                  <DialogDescription>
                    Add a website preview to this board or place it inside a galaxy.
                  </DialogDescription>
                </DialogHeader>
                <div className="py-4">
                  <Field>
                    <FieldLabel htmlFor="browser-tab-title">Tab title</FieldLabel>
                    <Input
                      id="browser-tab-title"
                      name="title"
                      type="text"
                      placeholder="New Browser Tab"
                      defaultValue="New Browser Tab"
                      maxLength={500}
                      required
                    />
                    <FieldLabel htmlFor="browser-tab-url">Website URL (optional)</FieldLabel>
                    <Input
                      id="browser-tab-url"
                      name="url"
                      type="url"
                      placeholder="https://example.com"
                    />
                    <FieldDescription>
                      Leave this blank to add an empty tab. You can search or enter a website later.
                    </FieldDescription>
                    <FieldLabel htmlFor="browser-tab-galaxy">Place in</FieldLabel>
                    <select
                      id="browser-tab-galaxy"
                      name="galaxy"
                      defaultValue=""
                      className="h-8 w-full rounded-lg border border-input bg-transparent px-2.5 text-sm"
                    >
                      <option value="">Board</option>
                      {board?.galaxies?.map((galaxy) => (
                        <option key={galaxy.id} value={galaxy.id}>
                          {galaxy.name || "Untitled galaxy"}
                        </option>
                      ))}
                    </select>
                    {browserTabError && (
                      <FieldDescription className="text-red-500">
                        {browserTabError}
                      </FieldDescription>
                    )}
                  </Field>
                </div>
                <DialogFooter>
                  <DialogClose render={<Button variant="outline" type="button">Cancel</Button>} />
                  <Button type="submit" disabled={isAddingBrowserTab || !board}>
                    {isAddingBrowserTab ? "Adding..." : "Add Browser Tab"}
                  </Button>
                </DialogFooter>
              </form>
            </DialogContent>
          </Dialog>

          <div className="relative" ref={moreMenuRef}>
            {moreOpen && (
              <div
                id="board-more-options"
                className="absolute bottom-full left-1/2 z-20 mb-3 flex h-[min(24rem,calc(100dvh-8rem))] w-[min(22rem,calc(100vw-2rem))] -translate-x-1/2 flex-col overflow-hidden rounded-2xl border border-slate-200 bg-white/95 p-3 shadow-xl backdrop-blur animate-in fade-in-0 slide-in-from-bottom-2"
                role="region"
                aria-labelledby="board-more-options-title"
                onClick={(event) => event.stopPropagation()}
              >
                <div className="mb-3 shrink-0 px-1">
                  <h2 id="board-more-options-title" className="text-sm font-semibold text-slate-800">
                    More tools
                  </h2>
                  <p className="mt-0.5 text-xs text-slate-500">
                    More ways to build your board
                  </p>
                  {browserTabError && (
                    <p className="mt-2 text-xs text-rose-600" role="alert">
                      {browserTabError}
                    </p>
                  )}
                </div>
                <div
                  className="grid min-h-0 flex-1 auto-rows-21 grid-flow-dense grid-cols-3 gap-2 overflow-y-auto overscroll-contain p-1"
                  role="group"
                  aria-label="Board tools"
                  tabIndex={0}
                >
                  {MORE_TOOLS.map(({ label, icon: Icon, size }) => (
                    <button
                      key={label}
                      type="button"
                      disabled={label !== "Browser Tab"}
                      title={label === "Browser Tab"
                        ? "Best for quick Wikipedia research and YouTube/Spotify embed links. Reddit, logins, and restricted sites won't open here."
                        : undefined}
                      aria-label={
                        label === "Browser Tab"
                          ? "Add a browser tab"
                          : `${label}, coming soon`
                      }
                      onClick={label === "Browser Tab"
                        ? () => setBrowserTabDialogOpen(true)
                        : undefined}
                      className={`relative flex min-w-0 items-center gap-2 rounded-xl border border-slate-200 bg-white px-3 text-left text-slate-700 shadow-sm transition-colors hover:border-slate-300 hover:bg-slate-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-slate-400 focus-visible:ring-offset-2 ${
                        size === "wide"
                          ? "col-span-2 flex-row"
                          : size === "tall"
                            ? "row-span-2 flex-col justify-center px-2 text-center"
                            : "col-span-1 flex-col justify-center px-2 text-center"
                      }`}
                    >
                      <Icon aria-hidden="true" className="size-5 shrink-0 text-slate-600" />
                      {label === "Browser Tab" && (
                        <span
                          aria-hidden="true"
                          className="absolute right-1.5 top-1.5 inline-flex size-4 items-center justify-center rounded-full bg-amber-300 text-[10px] font-bold leading-none text-amber-950 shadow-sm"
                        >
                          i
                        </span>
                      )}
                      <span className="min-w-0">
                        <span className="block truncate text-xs font-medium">{label}</span>
                        {label !== "Browser Tab" && (
                          <span className="mt-0.5 block text-[10px] text-slate-400">Coming soon</span>
                        )}
                      </span>
                    </button>
                  ))}
                  <p className="col-span-3 px-1 py-1 text-center text-[11px] text-slate-400" aria-hidden="true">
                    More tools will appear here
                  </p>
                </div>
              </div>
            )}
            <Button
              type="button"
              variant="outline"
              aria-expanded={moreOpen}
              aria-controls="board-more-options"
              onClick={() => setMoreOpen((open) => !open)}
            >
              More
              <ChevronUp
                aria-hidden="true"
                className={`size-4 transition-transform ${moreOpen ? "rotate-180" : ""}`}
              />
            </Button>
          </div>
        </Panel>
        <MiniMap pannable zoomable />
      </ReactFlow>
    </div>
  );
}

export default Boards;
