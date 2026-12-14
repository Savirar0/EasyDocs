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

const BOARD_WIDTH = 5000;
const BOARD_HEIGHT = 3000;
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
  const flowInstanceRef = useRef(null);

  const getBrowserTabFitSize = (galaxyId = null) => {
    const flowElement = ref.current?.querySelector(".react-flow");
    const zoom = flowInstanceRef.current?.getZoom?.() || 0.85;
    const availableWidth = flowElement?.clientWidth || window.innerWidth;
    const availableHeight = flowElement?.clientHeight || window.innerHeight;
    let width = Math.round((availableWidth * 0.86) / zoom);
    let height = Math.round((availableHeight * 0.82) / zoom);

    width = Math.min(width, BOARD_WIDTH - 80);
    height = Math.min(height, BOARD_HEIGHT - 80);

    if (galaxyId) {
      const galaxy = board?.galaxies?.find(
        (item) => String(item.id) === String(galaxyId)
      );
      if (galaxy) {
        width = Math.min(width, Number(galaxy.width) - 32);
        height = Math.min(height, Number(galaxy.height) - 80);
      }
    }

    return {
      width: Math.max(300, width),
      height: Math.max(240, height),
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

    const handleBrowserTabFitToScreen = async (browserTabId, galaxyId) => {
      if (!token) throw new Error("You must be signed in to resize this tab.");

      const fitSize = getBrowserTabFitSize(galaxyId);
      const currentNode = nodes.find((node) => node.id === String(browserTabId));
      if (!currentNode) throw new Error("Browser tab could not be found.");

      const position = galaxyId
        ? { x: 20, y: 56 }
        : {
            x: Math.min(
              Math.max(currentNode.position.x, 0),
              BOARD_WIDTH - fitSize.width
            ),
            y: Math.min(
              Math.max(currentNode.position.y, 0),
              BOARD_HEIGHT - fitSize.height
            ),
          };
      const dimensions = {
        ...position,
        width: fitSize.width,
        height: fitSize.height,
      };

      const response = await authFetch(
        `http://127.0.0.1:8000/api/workspace/board/browsertabs/${browserTabId}/`,
        {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            x_position: dimensions.x,
            y_position: dimensions.y,
            width: dimensions.width,
            height: dimensions.height,
          }),
        }
      );
      const result = response.status === 204 ? {} : await response.json();
      if (!response.ok) {
        throw new Error(
          `Failed to fit browser tab to screen (${response.status})`
        );
      }

      setNodes((currentNodes) => currentNodes.map((node) => (
        node.id === String(browserTabId)
          ? {
              ...node,
              position,
              style: {
                ...node.style,
                width: dimensions.width,
                height: dimensions.height,
              },
            }
          : node
      )));
      if (result.data) {
        const updatedTab = result.data;
        setBoard((currentBoard) => currentBoard ? {
          ...currentBoard,
          browsertabs: (currentBoard.browsertabs || []).map((tab) => (
            String(tab.id) === String(browserTabId) ? updatedTab : tab
          )),
          galaxies: (currentBoard.galaxies || []).map((galaxy) => ({
            ...galaxy,
            browsertabs: (galaxy.browsertabs || []).map((tab) => (
              String(tab.id) === String(browserTabId) ? updatedTab : tab
            )),
          })),
        } : currentBoard);
      }
    };

    try {
      const response = await authFetch(
        `http://127.0.0.1:8000/api/workspace/board/browsertabs/${browserTabId}/`,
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
            }
          : node
      )));
    } catch (error) {
      console.error("Browser tab resize update error:", error);
    }
  };

  const deleteBrowserTab = async (browserTabId) => {
    if (!token) throw new Error("You must be signed in to delete this tab.");

    const response = await authFetch(
      `http://127.0.0.1:8000/api/workspace/board/browsertabs/${browserTabId}/`,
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

    const response = await authFetch(
      `http://127.0.0.1:8000/api/workspace/board/browsertabs/${browserTabId}/`,
      {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ url: nextUrl }),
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
              description: updatedTab.description,
              previewImage: updatedTab.preview_image,
              faviconUrl: updatedTab.favicon_url,
            },
          }
        : node
    )));
    return updatedTab;
  };

  const handleBrowserTabMoveToGalaxy = async (browserTabId, galaxyId) => {
    if (!token) throw new Error("You must be signed in to move this tab.");

    const response = await authFetch(
      `http://127.0.0.1:8000/api/workspace/board/browsertabs/${browserTabId}/`,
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
            description: browsertab.description,
            previewImage: browsertab.preview_image,
            faviconUrl: browsertab.favicon_url,
            nodeCategory: "browserTab",
            onResizeEnd: handleBrowserTabResize,
            onNavigate: handleBrowserTabNavigate,
            onDelete: deleteBrowserTab,
            onFitToScreen: handleBrowserTabFitToScreen,
            onMoveToGalaxy: handleBrowserTabMoveToGalaxy,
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
          description: browserTab.description,
          previewImage: browserTab.preview_image,
          faviconUrl: browserTab.favicon_url,
          nodeCategory: "browserTab",
          onResizeEnd: handleBrowserTabResize,
          onNavigate: handleBrowserTabNavigate,
          onDelete: deleteBrowserTab,
          onFitToScreen: handleBrowserTabFitToScreen,
          onMoveToGalaxy: handleBrowserTabMoveToGalaxy,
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

  const getPrimaryBoard = async () => {
    if (!token) return;

    try {
      const response = await authFetch(
        "http://127.0.0.1:8000/api/workspace/board/"
      );
      if (!response.ok) {
        throw new Error(`Failed to fetch board (${response.status})`);
      }
      const data = await response.json();
      setBoard(data);
      setNodes(
        mapBoardNodes({
          galaxiesList: data.galaxies,
          browserTabsList: data.browsertabs,
        })
      );
    } catch (error) {
      console.error("Dashboard Fetch Error:", error);
    }
  };

  const handleNodeDragStop = async (event, node) => {
    if (!token) return;

    const category = node.data?.nodeCategory;
    const url = category === "browserTab"
      ? `http://127.0.0.1:8000/api/workspace/board/browsertabs/${node.id}/`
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

      await getPrimaryBoard();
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

      await getPrimaryBoard();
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
    const fitSize = getBrowserTabFitSize(galaxyId);
    const openPosition = galaxy
      ? { x: 20, y: 56 }
      : findOpenGalaxyPosition(fitSize.width, fitSize.height);

    setIsAddingBrowserTab(true);
    try {
      if (!openPosition) {
        throw new Error("There is no open space on the board for a browser tab.");
      }

      const requestBody = {
        board: board.id,
        title: formData.get("title"),
        x_position: openPosition.x,
        y_position: openPosition.y,
        width: fitSize.width,
        height: fitSize.height,
      };
      if (galaxyId) requestBody.galaxy = galaxyId;
      const requestedUrl = formData.get("url")?.trim();
      if (requestedUrl) requestBody.url = requestedUrl;

      const response = await authFetch(
        "http://127.0.0.1:8000/api/workspace/board/browsertabs/",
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

      await getPrimaryBoard();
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
    getPrimaryBoard();
  }, [token]);

  return (
    <div ref={ref} className="relative w-screen h-screen bg-slate-50">
      {board && (
        <div className="absolute top-4 left-4 z-10 rounded-lg bg-white/80 backdrop-blur px-3 py-1.5 text-sm font-medium text-slate-700 shadow-sm border border-slate-200">
          {board.company} · {board.board}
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

          <div className="relative">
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
                      aria-label={
                        label === "Browser Tab"
                          ? "Add a browser tab"
                          : `${label}, coming soon`
                      }
                      onClick={label === "Browser Tab"
                        ? () => setBrowserTabDialogOpen(true)
                        : undefined}
                      className={`flex min-w-0 items-center gap-2 rounded-xl border border-slate-200 bg-white px-3 text-left text-slate-700 shadow-sm transition-colors hover:border-slate-300 hover:bg-slate-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-slate-400 focus-visible:ring-offset-2 ${
                        size === "wide"
                          ? "col-span-2 flex-row"
                          : size === "tall"
                            ? "row-span-2 flex-col justify-center px-2 text-center"
                            : "col-span-1 flex-col justify-center px-2 text-center"
                      }`}
                    >
                      <Icon aria-hidden="true" className="size-5 shrink-0 text-slate-600" />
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