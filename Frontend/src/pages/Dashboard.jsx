import { useActionState, useState, useEffect } from 'react'
import { useAuth } from '@/context/auth'
import { DonutChart, Card, Title } from "@tremor/react";
import { ArrowUpRight, Building2, ShieldCheck, Users } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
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
    DropdownMenu,
    DropdownMenuContent,
    DropdownMenuItem,
    DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";

function Dashboard() {

    const {role, companyId, companyName, token, authFetch} = useAuth();

    const[totalEmp, setTotalEmp] = useState(0);
    const[managementCount, setManagementCount] = useState(0);
    const[employeeCount, setEmployeeCount] = useState(0);
    const [boards, setBoards] = useState(null);
    const [boardsError, setBoardsError] = useState("");
    const [userRole, setUserRole] = useState();
    const [team, setTeam] = useState(null);
    const [teamError, setTeamError] = useState("");
    const [teamMessage, setTeamMessage] = useState("");
    const [createTeamOpen, setCreateTeamOpen] = useState(false);
    const [joinTeamOpen, setJoinTeamOpen] = useState(false);
    const [state, formAction, isPending] = useActionState(saveEmployee, {
        success: false,
        message: 'Registration not submitted.',
    });
    async function saveEmployee(prevState, formData){
        const password = formData.get("password");
        const confirm_password = formData.get("password2");

        if(password != confirm_password){

        return{
            success: false,
            error: "Password don't match"
        };
        }

        try{
        const response = await authFetch("http://127.0.0.1:8000/api/register-employee/", {
            method: "POST",
            headers: { "Content-Type": "application/json", "Authorization": "Bearer " + token },

            body: JSON.stringify({
            name: formData.get("name"),
            mail: formData.get("email"),
            empId: formData.get("empId"),
            username: formData.get("username"),
            password: formData.get("password"),
            role: userRole,
            company: companyName,
            companyId: companyId,
            })
        });

        const data = await response.json();

        if(response.ok){
            return {
            success: true,
            message: "Company employee/management account created successfully."
            };
        }else{
            return{
            success: false,
            error: data.error || "Registration failure."
            };
        }

        } catch {
            return {
            success: false, error: "Network error, Server might be offline."
            };
        }
    }

    const getCount = async ()=>{
        if (role!="MANAGEMENT"){
            return{
                success: false,
                error: "You do not have access to this data."
            }
        }else{
            try {
                const response = await authFetch('http://127.0.0.1:8000/api/company-employee-count/', {
                headers: {
                    'Authorization': "Bearer " + token,
                }
                });
                if (!response.ok) {
                throw new Error('Failed to fetch data');
                }
                const data = await response.json();
                console.log("Fetched Employee Counts:", data);
                setTotalEmp(data?.Total_Company_Employees)
                setManagementCount(data?.Management)
                setEmployeeCount(data?.Employees)
            } catch (error) {
                console.error('Dashboard Fetch Error:', error);
            }
        }
    }

    useEffect(() => {
        getCount();
    }, [role, token]);

    useEffect(() => {
        if (!token) return;

        const getBoards = async () => {
            try {
                setBoardsError("");
                const response = await authFetch("http://127.0.0.1:8000/api/workspace/boards/");
                if (!response.ok) {
                    throw new Error(`Failed to fetch boards (${response.status})`);
                }
                setBoards(await response.json());
            } catch (error) {
                console.error("Boards Fetch Error:", error);
                setBoardsError("Unable to load boards.");
            }
        };

        getBoards();
    }, [token, authFetch]);

    useEffect(() => {
        if (!token || role === "MANAGEMENT") return;

        const getTeam = async () => {
            try {
                const response = await authFetch("http://127.0.0.1:8000/api/team/");
                const data = await response.json();
                if (!response.ok) {
                    throw new Error(data.error || "Unable to load team.");
                }
                setTeam(data.team);
            } catch (error) {
                setTeamError(error.message || "Unable to load team.");
            }
        };

        getTeam();
    }, [role, token, authFetch]);

    const submitTeamAction = async (event, endpoint, body, closeDialog) => {
        event.preventDefault();
        setTeamError("");
        setTeamMessage("");

        try {
            const response = await authFetch(`http://127.0.0.1:8000/api/${endpoint}`, {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify(body),
            });
            const data = await response.json();
            if (!response.ok) {
                throw new Error(data.error || "The request failed.");
            }

            setTeamMessage(data.message || "Team created successfully.");
            closeDialog(false);
            const teamResponse = await authFetch("http://127.0.0.1:8000/api/team/");
            const teamData = await teamResponse.json();
            if (teamResponse.ok) setTeam(teamData.team);
            const boardsResponse = await authFetch("http://127.0.0.1:8000/api/workspace/boards/");
            if (boardsResponse.ok) setBoards(await boardsResponse.json());
        } catch (error) {
            setTeamError(error.message || "The request failed.");
        }
    };

    const reviewJoinRequest = async (requestId, decision) => {
        setTeamError("");
        setTeamMessage("");
        try {
            const response = await authFetch(`http://127.0.0.1:8000/api/team/requests/${requestId}/`, {
                method: "PATCH",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({ decision }),
            });
            const data = await response.json();
            if (!response.ok) {
                throw new Error(data.error || "Unable to update join request.");
            }
            setTeamMessage(data.message);
            const teamResponse = await authFetch("http://127.0.0.1:8000/api/team/");
            const teamData = await teamResponse.json();
            if (teamResponse.ok) setTeam(teamData.team);
            const boardsResponse = await authFetch("http://127.0.0.1:8000/api/workspace/boards/");
            if (boardsResponse.ok) setBoards(await boardsResponse.json());
        } catch (error) {
            setTeamError(error.message || "Unable to update join request.");
        }
    };

    const removeTeamMember = async (userId) => {
        setTeamError("");
        setTeamMessage("");
        try {
            const response = await authFetch(`http://127.0.0.1:8000/api/team/members/${userId}/`, {
                method: "DELETE",
            });
            if (!response.ok) {
                const data = await response.json();
                throw new Error(data.error || "Unable to remove team member.");
            }
            setTeamMessage("Member removed from the team.");
            const teamResponse = await authFetch("http://127.0.0.1:8000/api/team/");
            const teamData = await teamResponse.json();
            if (teamResponse.ok) setTeam(teamData.team);
            const boardsResponse = await authFetch("http://127.0.0.1:8000/api/workspace/boards/");
            if (boardsResponse.ok) setBoards(await boardsResponse.json());
        } catch (error) {
            setTeamError(error.message || "Unable to remove team member.");
        }
    };

    const chartData = [
        { name: "Management", amount: managementCount },
        { name: "Employees", amount: employeeCount },
    ];

    const teamChartData = team
        ? [
            { name: "Team lead", amount: 1 },
            { name: "Team members", amount: Math.max(0, team.members.length - 1) },
        ]
        : [
            { name: "Personal workspace", amount: 1 },
            { name: "Team members", amount: 0 },
        ];

    const maxGalaxyCount = Math.max(1, ...((boards || []).map((board) => board.galaxy_count)));
    const totalGalaxies = (boards || []).reduce((total, board) => total + board.galaxy_count, 0);

    return (
        <>
            {role=='MANAGEMENT' ?
                (
                <>
                <main className="flex min-h-screen w-screen flex-col p-2 space-y-6 bg-[#EFECE3]">
                    <section className="overflow-hidden rounded-xl border border-zinc-800 bg-[#9CB080] text-white shadow-lg shadow-zinc-900/10">
                        <div className="h-1 bg-orange-500" />
                        <div className="grid gap-8 p-6 sm:p-8 lg:grid-cols-[1fr_1.15fr] lg:items-center">
                            <div>
                                <div className="flex items-center gap-2 bg-[#273338]">
                                    <Building2 className="h-4 w-4" />
                                    <p className="text-xs font-semibold uppercase tracking-[0.18em] text-[#FF8F00]">
                                        EasyDocs Portal
                                    </p>
                                    <p className="text-xs font-semibold uppercase tracking-[0.18em] text-[#FF8F00]">
                                      ⫘⫘⫘⫘⫘⫘⏣⏣⏣𓇼 ⋆.˚ 𓆉 𓆝 𓆡⋆.˚ 𓇼⏣⏣⏣𐦂𖨆𐀪𖠋⏣⏣⏣⊹ ࣪ ﹏𓊝﹏𓂁﹏⊹ ࣪ ˖⏣⏣⏣⫘⫘⫘⫘⫘⫘
                                    </p>
                                </div>
                                <h1 className="mt-4 text-3xl font-semibold tracking-tight text-[#0D1C42] sm:text-4xl">
                                    Company overview
                                </h1>
                                <p className="mt-3 max-w-md text-sm font-extrabold leading-6 text-[#273338]">
                                    Your workspace at a glance. Manage your team and monitor documentation activity.
                                </p>
                            </div>
                            <div className="grid gap-3 sm:grid-cols-3">
                                <div className="border-l-2 border-orange-500 px-4 py-1">
                                    <p className="text-xs uppercase tracking-wider text-[#000000]">Role</p>
                                    <p className="mt-2 truncate text-sm font-extrabold text-[#273338]">{role}</p>
                                </div>
                                <div className="border-l border-zinc-700 px-4 py-1">
                                    <p className="text-xs uppercase tracking-wider text-[#000000]">Company ID</p>
                                    <p className="mt-2 truncate text-sm font-extrabold text-[#273338]">{companyId}</p>
                                </div>
                                <div className="border-l border-zinc-700 px-4 py-1">
                                    <p className="text-xs uppercase tracking-wider text-[#000000]">Company name</p>
                                    <p className="mt-2 truncate text-sm font-extrabold text-[#273338]">{companyName}</p>
                                </div>
                            </div>
                        </div>
                        <div className="flex flex-col gap-3 border-t border-zinc-800 bg-[#4A70A9] px-6 py-4 sm:flex-row sm:items-center sm:justify-between sm:px-8">
                            <div className="flex items-center gap-2 text-xs text-[#000000]">
                                <span className="h-2 w-2 rounded-full text-bold bg-[#0D1C42]" />
                                Management workspace
                            </div>
                            <div className="shrink-0">
                        {role=="MANAGEMENT" ? (<Dialog>
                            <DialogTrigger asChild>
                            <Button className="w-full bg-orange-500 text-sm font-semibold text-black hover:bg-orange-400 sm:w-auto">
                                <Users className="mr-2 h-4 w-4" />
                                Add employees
                            </Button>
                            </DialogTrigger>

                            <DialogContent className="sm:max-w-md">
                            <form action={formAction}>
                                <DialogHeader>
                                <DialogTitle>Add Employees</DialogTitle>
                                <DialogDescription>
                                    Add your employees on EasyDocs, Enter their details below and click create. Share them the credentials for them to login.
                                </DialogDescription>
                                </DialogHeader>

                                <div className="grid gap-4 py-4">
                                <div className="grid gap-2">
                                    <Label htmlFor="email">Email</Label>
                                    <Input id="email" name="email" placeholder="test@example.com" />
                                </div>
                                <div className="grid gap-2">
                                    <Label htmlFor="name">Name</Label>
                                    <Input id="name" name="name" placeholder="Savirar" />
                                </div>
                                <div className='grid gap-2'>
                                    <Label htmlFor='empId'>Employee Id</Label>
                                    <Input id='empId' name='empId' placeholder='007'/>
                                </div>
                                <div className='grid gap-2'>
                                    <Label htmlFor='role'>Role</Label>
                                    <DropdownMenu>
                                    <DropdownMenuTrigger asChild>
                                        <Button variant="outline">{userRole || "Select Role"}</Button>
                                    </DropdownMenuTrigger>
                                    <DropdownMenuContent>
                                        <DropdownMenuItem onClick={() => setUserRole("MANAGEMENT")}>Management</DropdownMenuItem>
                                        <DropdownMenuItem onClick={() => setUserRole("EMPLOYEE")}>Employee</DropdownMenuItem>
                                    </DropdownMenuContent>
                                    </DropdownMenu>
                                </div>
                                <div className="grid gap-2">
                                    <Label htmlFor="username">Username</Label>
                                    <Input id="username" name="username" placeholder="Savirar0" />
                                </div>
                                <div className='grid gap-2'>
                                    <Label htmlFor="password">Password</Label>
                                    <Input id="password" name="password" placeholder="secret"/>
                                </div>
                                <div className='grid gap-2'>
                                    <Label htmlFor="password2">Confirm Password</Label>
                                    <Input id="password2" name="password2" placeholder="secret"/>
                                </div>
                                </div>

                                <DialogFooter className="gap-2 sm:gap-0">
                                <DialogClose asChild>
                                    <Button type="button" variant="outline">Cancel</Button>
                                </DialogClose>
                                <Button type="submit">Create</Button>
                                </DialogFooter>
                            </form>
                            </DialogContent>
                        </Dialog>) : ( <></> )}
                            </div>
                        </div>
                    </section>

                <section className="grid gap-4 p-2 sm:grid-cols-3">
                    <div className="rounded-2xl border border-zinc-200 bg-white p-5 shadow-sm">
                        <div className="flex items-start justify-between">
                            <p className="text-sm text-zinc-500">Total team</p>
                            <span className="rounded-xl bg-orange-50 p-2 text-orange-600"><Users className="h-4 w-4" /></span>
                        </div>
                        <p className="mt-4 text-3xl font-semibold tracking-tight text-zinc-950">{totalEmp}</p>
                        <p className="mt-1 text-xs text-zinc-400">Active company members</p>
                    </div>
                    <div className="rounded-2xl border border-zinc-200 bg-white p-5 shadow-sm">
                        <div className="flex items-start justify-between">
                            <p className="text-sm text-zinc-500">Employees</p>
                            <span className="rounded-xl bg-zinc-100 p-2 text-zinc-700"><ShieldCheck className="h-4 w-4" /></span>
                        </div>
                        <p className="mt-4 text-3xl font-semibold tracking-tight text-zinc-950">{employeeCount}</p>
                        <p className="mt-1 text-xs text-zinc-400">Across your workspace</p>
                    </div>
                    <div className="rounded-2xl border border-zinc-200 bg-white p-5 shadow-sm">
                        <div className="flex items-start justify-between">
                            <p className="text-sm text-zinc-500">Management</p>
                            <span className="rounded-xl bg-orange-500 p-2 text-black"><Building2 className="h-4 w-4" /></span>
                        </div>
                        <p className="mt-4 text-3xl font-semibold tracking-tight text-zinc-950">{managementCount}</p>
                        <p className="mt-1 text-xs text-zinc-400">People with admin access</p>
                    </div>
                </section>

                <section className="grid gap-6 p-2 lg:grid-cols-[0.85fr_1.15fr]">
                    <Card className="rounded-2xl border-zinc-200 p-6 shadow-sm">
                        <div className="flex items-start justify-between">
                            <div>
                                <Title className="text-zinc-950">Team composition</Title>
                                <p className="mt-1 text-sm text-zinc-500">People by account type</p>
                            </div>
                            <span className="rounded-full bg-orange-50 px-3 py-1 text-xs font-medium text-orange-700">Live</span>
                        </div>
                        <DonutChart
                            className="mt-4 h-56"
                            data={chartData}
                            category="amount"
                            index="name"
                            colors={["orange", "zinc"]}
                            showLabel={true}
                            variant="donut"
                        />
                    </Card>

                    <Card className="rounded-2xl border-zinc-200 p-6 shadow-sm">
                        <div className="flex items-start justify-between">
                            <div>
                                <Title className="text-zinc-950">Boards breakdown</Title>
                                <p className="mt-1 text-sm text-zinc-500">Galaxies in each documentation board</p>
                            </div>
                            <ArrowUpRight className="h-5 w-5 text-orange-500" />
                        </div>
                        <div className="mt-7 space-y-5">
                            {boardsError ? (
                                <p className="text-sm text-red-500">{boardsError}</p>
                            ) : boards === null ? (
                                <p className="text-sm text-zinc-500">Loading boards...</p>
                            ) : boards.length === 0 ? (
                                <p className="text-sm text-zinc-500">No boards available.</p>
                            ) : boards.map((board, index) => (
                                <div key={board.id}>
                                    <div className="mb-2 flex items-center justify-between text-sm">
                                        <span className="font-medium text-zinc-700">{board.name || board.board_type}</span>
                                        <span className="tabular-nums text-zinc-400">{board.galaxy_count.toLocaleString()}</span>
                                    </div>
                                    <div className="h-2 overflow-hidden rounded-full bg-zinc-100">
                                        <div
                                            className={`h-full rounded-full ${index === 0 ? "bg-orange-500" : "bg-zinc-800"}`}
                                            style={{ width: `${(board.galaxy_count / maxGalaxyCount) * 100}%` }}
                                        />
                                    </div>
                                </div>
                            ))}
                        </div>
                    </Card>
                </section>
                </main>
                </>)
                :
                <main className="flex min-h-screen w-screen flex-col space-y-6 bg-[#EFECE3] p-2">
                    <section className="overflow-hidden rounded-xl border border-zinc-800 bg-[#9CB080] text-white shadow-lg shadow-zinc-900/10">
                        <div className="h-1 bg-orange-500" />
                        <div className="grid gap-8 p-6 sm:p-8 lg:grid-cols-[1fr_1.15fr] lg:items-center">
                            <div>
                                <div className="flex items-center gap-2 bg-[#273338]">
                                    <Building2 className="h-4 w-4" />
                                    <p className="text-xs font-semibold uppercase tracking-[0.18em] text-[#FF8F00]">
                                        EasyDocs Portal
                                    </p>
                                </div>
                                <h1 className="mt-4 text-3xl font-semibold tracking-tight text-[#0D1C42] sm:text-4xl">
                                    {team ? team.name : "Your workspace"}
                                </h1>
                                <p className="mt-3 max-w-md text-sm font-extrabold leading-6 text-[#273338]">
                                    Create a team or request to join one. Your personal board remains yours.
                                </p>
                            </div>
                            <div className="grid gap-3 sm:grid-cols-2">
                                <div className="border-l-2 border-orange-500 px-4 py-1">
                                    <p className="text-xs uppercase tracking-wider text-black">Role</p>
                                    <p className="mt-2 truncate text-sm font-extrabold text-[#273338]">{team?.role || role}</p>
                                </div>
                                <div className="border-l border-zinc-700 px-4 py-1">
                                    <p className="text-xs uppercase tracking-wider text-black">Team</p>
                                    <p className="mt-2 truncate text-sm font-extrabold text-[#273338]">{team?.name || "Not on a team"}</p>
                                </div>
                            </div>
                        </div>
                        <div className="flex flex-col gap-3 border-t border-zinc-800 bg-[#4A70A9] px-6 py-4 sm:flex-row sm:items-center sm:justify-between sm:px-8">
                            <div className="flex items-center gap-2 text-xs text-black">
                                <span className="h-2 w-2 rounded-full bg-[#0D1C42]" />
                                {team ? "Team workspace" : "Personal workspace"}
                            </div>
                            {!team && (
                                <div className="flex flex-wrap gap-2">
                                    <Dialog open={createTeamOpen} onOpenChange={setCreateTeamOpen}>
                                        <DialogTrigger asChild>
                                            <Button className="bg-orange-500 text-sm font-semibold text-black hover:bg-orange-400">
                                                <Users className="mr-2 h-4 w-4" /> Create team
                                            </Button>
                                        </DialogTrigger>
                                        <DialogContent className="sm:max-w-md">
                                            <form onSubmit={(event) => {
                                                const form = new FormData(event.currentTarget);
                                                submitTeamAction(event, "team/", {
                                                    name: form.get("name"),
                                                    domain: form.get("domain"),
                                                }, setCreateTeamOpen);
                                            }}>
                                                <DialogHeader>
                                                    <DialogTitle>Create a team</DialogTitle>
                                                    <DialogDescription>
                                                        This also creates the shared Team Board.
                                                    </DialogDescription>
                                                </DialogHeader>
                                                <div className="grid gap-4 py-4">
                                                    <div className="grid gap-2">
                                                        <Label htmlFor="team-name">Team name</Label>
                                                        <Input id="team-name" name="name" required maxLength={117} />
                                                    </div>
                                                    <div className="grid gap-2">
                                                        <Label htmlFor="team-domain">Domain (optional)</Label>
                                                        <Input id="team-domain" name="domain" placeholder="example.com" />
                                                    </div>
                                                </div>
                                                <DialogFooter>
                                                    <Button type="submit">Create</Button>
                                                </DialogFooter>
                                            </form>
                                        </DialogContent>
                                    </Dialog>
                                    <Dialog open={joinTeamOpen} onOpenChange={setJoinTeamOpen}>
                                        <DialogTrigger asChild>
                                            <Button
                                                variant="outline"
                                                className="border-[#273338] bg-[#273338] text-white hover:bg-[#1B2529] hover:text-white"
                                            >
                                                Join a team
                                            </Button>
                                        </DialogTrigger>
                                        <DialogContent className="sm:max-w-md">
                                            <form onSubmit={(event) => {
                                                const form = new FormData(event.currentTarget);
                                                submitTeamAction(event, "team/join/", {
                                                    code: form.get("code"),
                                                }, setJoinTeamOpen);
                                            }}>
                                                <DialogHeader>
                                                    <DialogTitle>Join a team</DialogTitle>
                                                    <DialogDescription>
                                                        Enter the code from the team lead. They will review your request.
                                                    </DialogDescription>
                                                </DialogHeader>
                                                <div className="grid gap-2 py-4">
                                                    <Label htmlFor="team-code">Team code</Label>
                                                    <Input id="team-code" name="code" required maxLength={16} />
                                                </div>
                                                <DialogFooter>
                                                    <Button type="submit">Send request</Button>
                                                </DialogFooter>
                                            </form>
                                        </DialogContent>
                                    </Dialog>
                                </div>
                            )}
                        </div>
                    </section>
                    {(teamError || teamMessage) && (
                        <p className={`rounded-lg p-3 text-sm ${teamError ? "bg-red-50 text-red-700" : "bg-green-50 text-green-700"}`}>
                            {teamError || teamMessage}
                        </p>
                    )}
                    {team && (
                        <section className="rounded-2xl border border-zinc-200 bg-white p-5 shadow-sm">
                            <h2 className="text-lg font-semibold text-zinc-950">You are on {team.name}</h2>
                            <p className="mt-1 text-sm text-zinc-500">
                                {team.role === "LEAD"
                                    ? `Share this code with people you want to invite: ${team.code}`
                                    : "Your join request was approved. You can now access the Team Board."}
                            </p>
                        </section>
                    )}
                    {team?.role === "LEAD" && (
                        <section className="grid gap-6 p-2 lg:grid-cols-2">
                            <Card className="rounded-2xl border-zinc-200 p-6 shadow-sm">
                                <div className="flex items-start justify-between">
                                    <div>
                                        <Title className="text-zinc-950">Team members</Title>
                                        <p className="mt-1 text-sm text-zinc-500">Accounts that can access the Team Board</p>
                                    </div>
                                    <Users className="h-5 w-5 text-orange-500" />
                                </div>
                                <div className="mt-4 divide-y">
                                    {(team.members || []).map((member) => (
                                        <div key={member.id} className="flex items-center justify-between gap-3 py-3">
                                            <div>
                                                <p className="font-medium text-zinc-800">{member.name}</p>
                                                <p className="text-sm text-zinc-500">@{member.username}</p>
                                            </div>
                                            {member.id !== team.lead_id && (
                                                <Button
                                                    variant="outline"
                                                    className="border-red-200 text-red-700 hover:bg-red-50 hover:text-red-800"
                                                    onClick={() => removeTeamMember(member.id)}
                                                >
                                                    Remove
                                                </Button>
                                            )}
                                        </div>
                                    ))}
                                </div>
                            </Card>

                            <Card className="rounded-2xl border-zinc-200 p-6 shadow-sm">
                                <div className="flex items-start justify-between">
                                    <div>
                                        <Title className="text-zinc-950">Join requests</Title>
                                        <p className="mt-1 text-sm text-zinc-500">Accept or decline requests to add accounts</p>
                                    </div>
                                    <ShieldCheck className="h-5 w-5 text-orange-500" />
                                </div>
                                {!team.requests?.length ? (
                                    <p className="mt-4 text-sm text-zinc-500">No pending requests.</p>
                                ) : (
                                    <div className="mt-4 divide-y">
                                        {team.requests.map((request) => (
                                            <div key={request.id} className="flex flex-wrap items-center justify-between gap-3 py-3">
                                                <div>
                                                    <p className="font-medium text-zinc-800">{request.name}</p>
                                                    <p className="text-sm text-zinc-500">@{request.username}</p>
                                                </div>
                                                <div className="flex gap-2">
                                                    <Button onClick={() => reviewJoinRequest(request.id, "ACCEPTED")}>
                                                        Accept
                                                    </Button>
                                                    <Button
                                                        variant="outline"
                                                        className="border-zinc-300 text-zinc-800 hover:bg-zinc-100"
                                                        onClick={() => reviewJoinRequest(request.id, "DECLINED")}
                                                    >
                                                        Decline
                                                    </Button>
                                                </div>
                                            </div>
                                        ))}
                                    </div>
                                )}
                            </Card>
                        </section>
                    )}

                    <section className="grid gap-4 p-2 sm:grid-cols-3">
                        <div className="rounded-2xl border border-zinc-200 bg-white p-5 shadow-sm">
                            <div className="flex items-start justify-between">
                                <p className="text-sm text-zinc-500">Team members</p>
                                <span className="rounded-xl bg-orange-50 p-2 text-orange-600"><Users className="h-4 w-4" /></span>
                            </div>
                            <p className="mt-4 text-3xl font-semibold tracking-tight text-zinc-950">{team?.members.length ?? 0}</p>
                            <p className="mt-1 text-xs text-zinc-400">{team ? "Accounts on your team" : "Create or join a team to collaborate"}</p>
                        </div>
                        <div className="rounded-2xl border border-zinc-200 bg-white p-5 shadow-sm">
                            <div className="flex items-start justify-between">
                                <p className="text-sm text-zinc-500">Your boards</p>
                                <span className="rounded-xl bg-zinc-100 p-2 text-zinc-700"><ShieldCheck className="h-4 w-4" /></span>
                            </div>
                            <p className="mt-4 text-3xl font-semibold tracking-tight text-zinc-950">{boards?.length ?? 0}</p>
                            <p className="mt-1 text-xs text-zinc-400">Personal and shared boards</p>
                        </div>
                        <div className="rounded-2xl border border-zinc-200 bg-white p-5 shadow-sm">
                            <div className="flex items-start justify-between">
                                <p className="text-sm text-zinc-500">Board sections</p>
                                <span className="rounded-xl bg-orange-500 p-2 text-black"><Building2 className="h-4 w-4" /></span>
                            </div>
                            <p className="mt-4 text-3xl font-semibold tracking-tight text-zinc-950">{totalGalaxies}</p>
                            <p className="mt-1 text-xs text-zinc-400">Across boards you can access</p>
                        </div>
                    </section>

                    <section className="grid gap-6 p-2 lg:grid-cols-[0.85fr_1.15fr]">
                        <Card className="rounded-2xl border-zinc-200 p-6 shadow-sm">
                            <div className="flex items-start justify-between">
                                <div>
                                    <Title className="text-zinc-950">Team composition</Title>
                                    <p className="mt-1 text-sm text-zinc-500">People by team role</p>
                                </div>
                                <span className="rounded-full bg-orange-50 px-3 py-1 text-xs font-medium text-orange-700">Live</span>
                            </div>
                            <DonutChart
                                className="mt-4 h-56"
                                data={teamChartData}
                                category="amount"
                                index="name"
                                colors={["orange", "zinc"]}
                                showLabel={true}
                                variant="donut"
                            />
                        </Card>

                        <Card className="rounded-2xl border-zinc-200 p-6 shadow-sm">
                            <div className="flex items-start justify-between">
                                <div>
                                    <Title className="text-zinc-950">Boards breakdown</Title>
                                    <p className="mt-1 text-sm text-zinc-500">Galaxies in each documentation board</p>
                                </div>
                                <ArrowUpRight className="h-5 w-5 text-orange-500" />
                            </div>
                            <div className="mt-7 space-y-5">
                                {boardsError ? (
                                    <p className="text-sm text-red-500">{boardsError}</p>
                                ) : boards === null ? (
                                    <p className="text-sm text-zinc-500">Loading boards...</p>
                                ) : boards.length === 0 ? (
                                    <p className="text-sm text-zinc-500">No boards available.</p>
                                ) : boards.map((board, index) => (
                                    <div key={board.id}>
                                        <div className="mb-2 flex items-center justify-between text-sm">
                                            <span className="font-medium text-zinc-700">{board.name || board.board_type}</span>
                                            <span className="tabular-nums text-zinc-400">{board.galaxy_count.toLocaleString()}</span>
                                        </div>
                                        <div className="h-2 overflow-hidden rounded-full bg-zinc-100">
                                            <div
                                                className={`h-full rounded-full ${index === 0 ? "bg-orange-500" : "bg-zinc-800"}`}
                                                style={{ width: `${(board.galaxy_count / maxGalaxyCount) * 100}%` }}
                                            />
                                        </div>
                                    </div>
                                ))}
                            </div>
                        </Card>
                    </section>
                </main>
            }
        </>
    )
}

export default Dashboard