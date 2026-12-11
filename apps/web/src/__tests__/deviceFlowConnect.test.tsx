import { act, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { DeviceFlowConnect } from "../components/DeviceFlowConnect";
import { githubAuth, githubClientId, tokenStorage } from "../lib/contribution/auth";

vi.mock("../lib/contribution/auth", () => ({
  githubClientId: vi.fn(() => "cid-123"),
  githubAuth: {
    startDeviceFlow: vi.fn(),
    pollDeviceToken: vi.fn(),
    fetchViewerLogin: vi.fn(),
  },
  tokenStorage: {
    read: vi.fn<() => string | null>(() => null),
    save: vi.fn(),
    clear: vi.fn(),
  },
}));

const startDeviceFlow = vi.mocked(githubAuth.startDeviceFlow);
const pollDeviceToken = vi.mocked(githubAuth.pollDeviceToken);
const fetchViewerLogin = vi.mocked(githubAuth.fetchViewerLogin);
const clientId = vi.mocked(githubClientId);
const readToken = vi.mocked(tokenStorage.read);
const saveToken = vi.mocked(tokenStorage.save);
const clearToken = vi.mocked(tokenStorage.clear);

const GRANT = {
  device_code: "dc-1",
  user_code: "ABCD-1234",
  verification_uri: "https://github.com/login/device",
  expires_in: 900,
  interval: 5,
};

function deferredPoll(): { promise: Promise<string>; resolve: (token: string) => void } {
  let resolve: (token: string) => void = () => {};
  const promise = new Promise<string>((settle) => {
    resolve = settle;
  });
  return { promise, resolve };
}

beforeEach(() => {
  vi.clearAllMocks();
  clientId.mockReturnValue("cid-123");
  readToken.mockReturnValue(null);
});

describe("DeviceFlowConnect", () => {
  it("renders nothing when no OAuth client id is configured", () => {
    clientId.mockReturnValue(null);
    const { container } = render(<DeviceFlowConnect online onSessionChange={() => {}} />);
    expect(container).toBeEmptyDOMElement();
  });

  it("shows the device code and verification link, then the connected identity", async () => {
    const user = userEvent.setup();
    const poll = deferredPoll();
    startDeviceFlow.mockResolvedValue(GRANT);
    pollDeviceToken.mockReturnValue(poll.promise);
    fetchViewerLogin.mockResolvedValue("octocat");
    const onSessionChange = vi.fn();
    render(<DeviceFlowConnect online onSessionChange={onSessionChange} />);

    await user.click(screen.getByRole("button", { name: "连接 GitHub" }));
    expect(await screen.findByText("ABCD-1234")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "复制代码" })).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "打开 GitHub 授权页" })).toHaveAttribute(
      "href",
      "https://github.com/login/device",
    );
    expect(screen.getByLabelText("记住令牌（保存在本机，存在泄露风险）")).not.toBeChecked();
    expect(pollDeviceToken).toHaveBeenCalledWith(
      expect.objectContaining({ clientId: "cid-123", deviceCode: "dc-1", intervalSeconds: 5 }),
    );

    await act(async () => {
      poll.resolve("ghu_1");
    });
    expect(await screen.findByText("已连接：@octocat")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "断开" })).toBeInTheDocument();
    expect(saveToken).toHaveBeenCalledWith("ghu_1", false);
    expect(onSessionChange).toHaveBeenCalledWith({ token: "ghu_1", login: "octocat" });
  });

  it("persists the token when 记住令牌 is checked", async () => {
    const user = userEvent.setup();
    const poll = deferredPoll();
    startDeviceFlow.mockResolvedValue(GRANT);
    pollDeviceToken.mockReturnValue(poll.promise);
    fetchViewerLogin.mockResolvedValue("octocat");
    render(<DeviceFlowConnect online onSessionChange={() => {}} />);

    await user.click(screen.getByRole("button", { name: "连接 GitHub" }));
    await user.click(await screen.findByLabelText("记住令牌（保存在本机，存在泄露风险）"));
    await act(async () => {
      poll.resolve("ghu_2");
    });
    expect(await screen.findByText("已连接：@octocat")).toBeInTheDocument();
    expect(saveToken).toHaveBeenCalledWith("ghu_2", true);
  });

  it("clears the token and returns to the connect button when disconnecting", async () => {
    const user = userEvent.setup();
    readToken.mockReturnValue("ghu_existing");
    fetchViewerLogin.mockResolvedValue("octocat");
    const onSessionChange = vi.fn();
    render(<DeviceFlowConnect online onSessionChange={onSessionChange} />);

    expect(await screen.findByText("已连接：@octocat")).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "断开" }));
    expect(clearToken).toHaveBeenCalledTimes(1);
    expect(onSessionChange).toHaveBeenLastCalledWith(null);
    expect(screen.getByRole("button", { name: "连接 GitHub" })).toBeInTheDocument();
    expect(screen.queryByText(/已连接/)).toBeNull();
  });

  it("shows a readable alert when starting the device flow fails", async () => {
    const user = userEvent.setup();
    startDeviceFlow.mockRejectedValue(Object.assign(new Error("device-code -> HTTP 502"), { code: "upstream" }));
    render(<DeviceFlowConnect online onSessionChange={() => {}} />);

    await user.click(screen.getByRole("button", { name: "连接 GitHub" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("连接 GitHub 失败，请检查网络后重试");
    expect(screen.getByRole("button", { name: "连接 GitHub" })).toBeInTheDocument();
  });

  it("maps an expired grant to a retry prompt", async () => {
    const user = userEvent.setup();
    startDeviceFlow.mockResolvedValue(GRANT);
    pollDeviceToken.mockRejectedValue(Object.assign(new Error("授权码已过期"), { code: "expired_token" }));
    render(<DeviceFlowConnect online onSessionChange={() => {}} />);

    await user.click(screen.getByRole("button", { name: "连接 GitHub" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("授权已过期，请重新连接");
    expect(screen.getByRole("button", { name: "连接 GitHub" })).toBeInTheDocument();
  });
});
