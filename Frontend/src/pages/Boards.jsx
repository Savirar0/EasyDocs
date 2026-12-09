import React, { useState, useEffect } from "react";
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
import { Input } from "@/components/ui/input";
import {
  Field,
  FieldDescription,
  FieldLabel,
} from "@/components/ui/field";
import GalaxyComponent from "@/components/GalaxyComponent";
import AssetComponent from "@/components/AssetComponent";

const BOARD_WIDTH = 3000;
const BOARD_HEIGHT = 2000;
const BOARD_BOUNDS = [
  [0, 0],
  [BOARD_WIDTH, BOARD_HEIGHT],
];

const nodeTypes = {
  galaxy: GalaxyComponent,
  asset: AssetComponent,
};

function Boards() {
  const { token, authFetch } = useAuth();
  const [board, setBoard] = useState(null);
  const [nodes, setNodes, onNodesChange] = useNodesState([]);
  const [assetDialogOpen, setAssetDialogOpen] = useState(false);
  const [galaxyDialogOpen, setGalaxyDialogOpen] = useState(false);
  const [assetError, setAssetError] = useState("");
  const [galaxyError, setGalaxyError] = useState("");
  const [isUploadingAsset, setIsUploadingAsset] = useState(false);
  const [isAddingGalaxy, setIsAddingGalaxy] = useState(false);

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

  const mapBoardNodes = (galaxiesList = []) => {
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
            x: Number(asset.x_position) || 20,
            y: Number(asset.y_position) || 56,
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
    });

    return flowNodes;
  };

  const findOpenGalaxyPosition = (width, height, gap = 30) => {
    const existingGalaxies = nodes.filter(
      (n) => n.data?.nodeCategory === "galaxy"
    );

    for (let y = 40; y <= BOARD_HEIGHT - height; y += 50) {
      for (let x = 40; x <= BOARD_WIDTH - width; x += 50) {
        const collides = existingGalaxies.some((g) => {
          const gw = Number(g.style?.width) || 500;
          const gh = Number(g.style?.height) || 500;
          return (
            x < g.position.x + gw + gap &&
            x + width + gap > g.position.x &&
            y < g.position.y + gh + gap &&
            y + height + gap > g.position.y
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
      setNodes(mapBoardNodes(data.galaxies));
    } catch (error) {
      console.error("Dashboard Fetch Error:", error);
    }
  };

  const handleNodeDragStop = async (event, node) => {
    if (!token) return;

    const url = node.parentId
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

  useEffect(() => {
    getPrimaryBoard();
  }, [token]);

  return (
    <div className="relative w-screen h-screen bg-slate-50">
      {board && (
        <div className="absolute top-4 left-4 z-10 rounded-lg bg-white/80 backdrop-blur px-3 py-1.5 text-sm font-medium text-slate-700 shadow-sm border border-slate-200">
          {board.company} · {board.board}
        </div>
      )}
      <ReactFlow
        nodes={nodes}
        nodeTypes={nodeTypes}
        onNodesChange={onNodesChange}
        onNodeDragStop={handleNodeDragStop}
        nodeExtent={BOARD_BOUNDS}
        translateExtent={BOARD_BOUNDS}
        defaultViewport={{ x: 0, y: 0, zoom: 0.85 }}
        minZoom={0.4}
        maxZoom={1.5}
      >
        <Background variant="dots" gap={20} size={2} color="#cbd5e1" />
        <Controls />
        <Panel className="bg-white/90 backdrop-blur border border-black shadow-md rounded-full px-4 py-2" position="bottom-center">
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

          <Dialog>
            <DialogTrigger render={<Button variant="outline">More</Button>} />
            <DialogContent>
              <DialogHeader>
                <DialogTitle>Sticky Footer</DialogTitle>
                <DialogDescription>
                  This dialog has a.
                </DialogDescription>
              </DialogHeader>
              <div className="-mx-4 no-scrollbar max-h-[50vh] overflow-y-auto px-4">
                <p className="mb-4 leading-normal">
                  l
                </p>
              </div>
              <DialogFooter>
                <DialogClose render={<Button variant="outline">Close</Button>} />
              </DialogFooter>
            </DialogContent>
          </Dialog>
        </Panel>
        <MiniMap pannable zoomable />
      </ReactFlow>
    </div>
  );
}

export default Boards;