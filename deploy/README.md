# 운영 배포 가이드 (AWS Lightsail + Docker + Caddy)

| 구분   | 위치                                 | 주소                             |
| ------ | ------------------------------------ | -------------------------------- |
| 프론트 | AWS Amplify                          | `https://budget.kanggu7.com`     |
| API    | AWS Lightsail (이 문서)              | `https://budget-api.kanggu7.com` |
| DB     | 기존 Supabase 프로젝트 (그대로 사용) | -                                |

서버 한 대에서 컨테이너 두 개가 돌아갑니다.

```
인터넷 ──443/80──▶ caddy (HTTPS 인증서 자동 발급) ──내부 네트워크──▶ api (NestJS, 4000) ──▶ Supabase
```

- `api`의 4000 포트는 밖으로 열리지 않습니다. 외부에서는 Caddy(80/443)를 통해서만 들어옵니다.
- 마이그레이션은 컨테이너가 뜰 때 자동으로 돌지 않습니다. 아래 7단계의 명령으로 직접 실행합니다.

이 폴더의 파일:

| 파일                      | 설명                                                              |
| ------------------------- | ----------------------------------------------------------------- |
| `docker-compose.prod.yml` | api + caddy 구성, 마이그레이션용 1회성 `migrate` 서비스           |
| `Caddyfile`               | 도메인 → `api:4000` 리버스 프록시, HTTPS 자동                     |
| `.env.prod.example`       | 운영 환경 변수 예시. 서버에서 `.env`로 복사해 채웁니다(커밋 금지) |

> 아래 명령은 **그대로 복사해서 붙여 넣으면** 되도록 썼습니다. `$` 같은 프롬프트 기호는 붙이지 않았습니다.

---

## 체크리스트

- [ ] 1. Lightsail 인스턴스 만들기 (서울, Ubuntu 24.04, 1GB)
- [ ] 2. 고정 IP 붙이기, 방화벽 80/443 열기
- [ ] 3. SSH 접속, 스왑 메모리 추가
- [ ] 4. Docker 설치
- [ ] 5. DNS A 레코드 `budget-api.kanggu7.com` → 고정 IP
- [ ] 6. 코드 받기, `.env` 작성
- [ ] 7. `docker compose up -d`, 마이그레이션 실행
- [ ] 8. `https://budget-api.kanggu7.com/api/health` 확인
- [ ] 9. 프론트(Amplify)에서 API 주소 연결

---

## 1. Lightsail 인스턴스 만들기

[Lightsail 콘솔](https://lightsail.aws.amazon.com/) → **인스턴스 생성(Create instance)**

| 항목          | 선택                                            |
| ------------- | ----------------------------------------------- |
| 리전          | **서울 (ap-northeast-2)**, 가용 영역은 아무거나 |
| 플랫폼        | **Linux/Unix**                                  |
| 블루프린트    | **OS 전용(OS Only)** → **Ubuntu 24.04 LTS**     |
| 네트워크 유형 | 듀얼 스택(IPv4 + IPv6)                          |
| 요금제        | **$7/월 (1GB RAM, 2 vCPU, 40GB SSD)**           |
| 인스턴스 이름 | 예: `budget-api`                                |

**인스턴스 생성**을 누르고 상태가 **실행 중(Running)** 이 될 때까지 1~2분 기다립니다.

## 2. 고정 IP, 방화벽

### 고정 IP (Static IP)

인스턴스를 재시작해도 IP가 바뀌지 않게 고정 IP를 붙입니다. 인스턴스에 붙어 있는 동안은 무료입니다.

1. Lightsail 콘솔 → **네트워킹(Networking)** 탭 → **고정 IP 생성(Create static IP)**
2. 리전 서울, 연결할 인스턴스로 방금 만든 `budget-api` 선택 → 생성
3. 화면에 나온 IP 주소(예: `3.35.xxx.xxx`)를 메모해 둡니다. 5단계 DNS에 씁니다.

### 방화벽

인스턴스 → **네트워킹(Networking)** 탭 → **IPv4 방화벽**에서 규칙이 아래와 같도록 맞춥니다.

| 애플리케이션 | 프로토콜 | 포트 |
| ------------ | -------- | ---- |
| SSH          | TCP      | 22   |
| HTTP         | TCP      | 80   |
| HTTPS        | TCP      | 443  |

HTTPS(443)는 기본으로 없으니 **규칙 추가(Add rule)** → HTTPS를 고르세요. **IPv6 방화벽**에도 같은 규칙(HTTP, HTTPS)을 추가합니다.

> 80 포트는 닫지 마세요. Caddy가 인증서를 발급받을 때와 http → https 이동에 씁니다. 4000 포트는 열 필요가 없습니다.

## 3. SSH 접속, 스왑 메모리

인스턴스 화면의 **SSH를 사용하여 연결(Connect using SSH)** 버튼을 누르면 브라우저에 터미널이 열립니다. 이후 명령은 모두 이 터미널에 붙여 넣습니다.

1GB 메모리로는 서버에서 이미지를 빌드(`npm ci`, `nest build`)할 때 메모리가 모자랄 수 있습니다. 2GB 스왑을 먼저 만들어 둡니다(한 번만).

```bash
sudo fallocate -l 2G /swapfile
sudo chmod 600 /swapfile
sudo mkswap /swapfile
sudo swapon /swapfile
echo '/swapfile none swap sw 0 0' | sudo tee -a /etc/fstab
free -h
```

`free -h` 결과의 `Swap:` 줄에 `2.0Gi`가 보이면 됩니다.

## 4. Docker 설치

Docker 공식 저장소에서 설치합니다. 아래 블록을 통째로 붙여 넣으세요.

```bash
sudo apt-get update
sudo apt-get install -y ca-certificates curl git
sudo install -m 0755 -d /etc/apt/keyrings
sudo curl -fsSL https://download.docker.com/linux/ubuntu/gpg -o /etc/apt/keyrings/docker.asc
sudo chmod a+r /etc/apt/keyrings/docker.asc
echo "deb [arch=$(dpkg --print-architecture) signed-by=/etc/apt/keyrings/docker.asc] https://download.docker.com/linux/ubuntu $(. /etc/os-release && echo "${UBUNTU_CODENAME:-$VERSION_CODENAME}") stable" | sudo tee /etc/apt/sources.list.d/docker.list > /dev/null
sudo apt-get update
sudo apt-get install -y docker-ce docker-ce-cli containerd.io docker-buildx-plugin docker-compose-plugin
sudo usermod -aG docker $USER
```

마지막 줄은 `sudo` 없이 `docker`를 쓰게 해 줍니다. **반영하려면 SSH 창을 닫고 다시 접속**한 뒤 확인합니다.

```bash
docker --version
docker compose version
docker run --rm hello-world
```

`Hello from Docker!`가 나오면 설치 완료입니다. Docker는 서버가 재부팅되면 자동으로 다시 켜집니다.

## 5. DNS A 레코드

`kanggu7.com` 도메인을 관리하는 곳(Route 53, 가비아, Cloudflare 등)의 DNS 설정에서 레코드를 하나 추가합니다.

| 유형 | 이름(호스트) | 값                       | TTL         |
| ---- | ------------ | ------------------------ | ----------- |
| A    | `budget-api` | 2단계에서 메모한 고정 IP | 300(기본값) |

- Cloudflare를 쓴다면 프록시(주황 구름)를 **끄고 DNS only(회색 구름)** 로 두세요. 켜 두면 Caddy가 인증서를 발급받지 못할 수 있습니다.
- `budget.kanggu7.com`(Amplify) 레코드는 건드리지 않습니다.

반영됐는지 서버에서 확인합니다(몇 분 걸릴 수 있습니다). 고정 IP가 나오면 됩니다.

```bash
getent hosts budget-api.kanggu7.com
```

> **DNS가 반영된 뒤에** 7단계를 진행하세요. Caddy가 처음 뜰 때 Let's Encrypt에서 인증서를 받는데, DNS가 아직 이 서버를 가리키지 않으면 실패하고 잠시 뒤 재시도합니다.

## 6. 코드 받기, `.env` 작성

```bash
cd ~
git clone https://github.com/MoGyeongTae/account-book-server.git
cd ~/account-book-server/deploy
cp .env.prod.example .env
chmod 600 .env
```

JWT 비밀 값 두 개를 만듭니다. **두 줄이 서로 다른 값**으로 나오고, 각각 access/refresh에 씁니다.

```bash
openssl rand -base64 48
openssl rand -base64 48
```

`.env`를 편집기로 엽니다.

```bash
nano .env
```

채울 값:

| 변수                 | 넣을 값                                                                                                                                 |
| -------------------- | --------------------------------------------------------------------------------------------------------------------------------------- |
| `DATABASE_URL`       | Supabase 대시보드 → **Connect** → **Transaction pooler**(포트 **6543**) 주소. 끝의 `?pgbouncer=true&connection_limit=1`은 그대로 둡니다 |
| `DIRECT_URL`         | 같은 화면의 **Session pooler**(포트 **5432**) 주소                                                                                      |
| `JWT_ACCESS_SECRET`  | 위에서 만든 첫 번째 값                                                                                                                  |
| `JWT_REFRESH_SECRET` | 위에서 만든 두 번째 값                                                                                                                  |

`<password>`에는 Supabase DB 비밀번호를 넣고, `<...>` 꺾쇠는 모두 지웁니다. 나머지(`NODE_ENV=production`, `FRONTEND_ORIGIN=https://budget.kanggu7.com`, `SWAGGER_ENABLED=false` 등)는 그대로 둡니다.

저장: `Ctrl+O` → `Enter`, 나가기: `Ctrl+X`.

> - Lightsail은 IPv4로 나가기 때문에 Supabase 직결 주소(`db.<project-ref>.supabase.co`, IPv6 전용) 대신 Session pooler를 씁니다.
> - 비밀번호에 `@`, `#`, `/`, `:` 같은 특수문자가 있으면 URL 인코딩해야 합니다(예: `@` → `%40`).
> - `.env`는 이 서버에만 둡니다. 채팅·스크린샷·커밋에 올리지 마세요.

## 7. 실행, 마이그레이션

아래 명령은 모두 `~/account-book-server/deploy` 폴더에서 실행합니다.

### 7-1. 빌드하고 띄우기

```bash
cd ~/account-book-server/deploy
docker compose -f docker-compose.prod.yml up -d --build
```

처음에는 이미지 빌드 때문에 3~10분 걸립니다. 끝나면 상태를 봅니다.

```bash
docker compose -f docker-compose.prod.yml ps
```

`api`의 STATUS가 1분쯤 뒤 `Up ... (healthy)`가 되면 정상입니다. `(health: starting)`이면 잠시 기다리세요. `(unhealthy)`면 아래 "문제 해결"을 보세요.

### 7-2. 마이그레이션 적용

저장소의 마이그레이션(`prisma/migrations/`) 중 DB에 아직 없는 것만 적용합니다. 이미 적용된 것은 건너뛰고, 데이터를 지우지 않습니다.

```bash
docker compose -f docker-compose.prod.yml --profile tools run --rm migrate
```

- 처음 실행할 때 마이그레이션용 이미지를 한 번 더 빌드합니다.
- 마지막에 `All migrations have been successfully applied.` 또는 `No pending migrations to apply.`가 나오면 성공입니다.
- `migrate dev`, `migrate reset`은 운영 DB에서 **절대 실행하지 마세요**(데이터를 지울 수 있습니다). 여기서는 위 명령만 씁니다.

## 8. 확인

서버 안에서, 그리고 내 PC 브라우저에서 확인합니다.

```bash
curl -s https://budget-api.kanggu7.com/api/health
```

```json
{ "status": "ok", "database": "up", "uptime": 12.3, "timestamp": "..." }
```

- 브라우저에서 <https://budget-api.kanggu7.com/api/health> 를 열어 자물쇠(HTTPS) 표시와 위 응답이 보이면 완료입니다.
- `http://`로 접속해도 `https://`로 자동 이동합니다.
- 운영에서는 Swagger(`/docs`)가 꺼져 있어 404가 나는 것이 정상입니다.

## 9. 프론트(Amplify) 연결

- 프론트의 API 주소 환경 변수를 `https://budget-api.kanggu7.com/api` 로 설정하고 다시 배포합니다.
- 프론트(`budget.kanggu7.com`)와 API(`budget-api.kanggu7.com`)가 같은 등록 도메인(`kanggu7.com`) 아래에 있어서 refresh 토큰 쿠키(`SameSite=Lax`, 운영에서 `Secure`)가 정상 전송됩니다.
- CORS는 `.env`의 `FRONTEND_ORIGIN`(`https://budget.kanggu7.com`)만 허용합니다. 주소를 바꾸면 이 값도 바꾸고 재시작하세요.

---

## 자주 쓰는 명령

모두 `~/account-book-server/deploy` 폴더에서 실행합니다.

| 하고 싶은 일           | 명령                                                                   |
| ---------------------- | ---------------------------------------------------------------------- |
| 상태 보기              | `docker compose -f docker-compose.prod.yml ps`                         |
| API 로그 보기 (실시간) | `docker compose -f docker-compose.prod.yml logs -f --tail=100 api`     |
| Caddy 로그 보기        | `docker compose -f docker-compose.prod.yml logs -f --tail=100 caddy`   |
| `.env` 수정 후 반영    | `docker compose -f docker-compose.prod.yml up -d --force-recreate api` |
| 재시작                 | `docker compose -f docker-compose.prod.yml restart api`                |
| 전체 중지              | `docker compose -f docker-compose.prod.yml down`                       |

로그 보기에서 빠져나오려면 `Ctrl+C`(컨테이너는 계속 돕니다).

### 새 버전 배포 (main에 머지된 코드 반영)

```bash
cd ~/account-book-server
git pull
cd deploy
docker compose -f docker-compose.prod.yml up -d --build
docker compose -f docker-compose.prod.yml --profile tools run --rm migrate
docker image prune -f
```

- 새 마이그레이션이 없으면 `migrate`는 `No pending migrations to apply.`만 출력하고 끝납니다.
- 새 마이그레이션이 기존 코드와 호환되지 않는 변경(컬럼 삭제 등)이면, 배포 전에 PR 설명을 확인하세요.
- `docker image prune -f`는 이전 버전의 남은 이미지를 지워 디스크를 확보합니다.

### Swagger를 잠깐 켜기

`.env`에서 `SWAGGER_ENABLED=true`로 바꾸고 `docker compose -f docker-compose.prod.yml up -d --force-recreate api`. `https://budget-api.kanggu7.com/docs`에서 볼 수 있습니다. 다 봤으면 `false`로 되돌리고 같은 명령을 다시 실행하세요.

### 같은 서버에 다른 API 추가 (예: `loa-api.kanggu7.com`)

1. `docker-compose.prod.yml`에 서비스를 추가하고 `networks: [backend]`에 연결합니다(포트는 열지 않습니다).
2. `Caddyfile` 아래쪽 주석 예시처럼 도메인 블록을 추가합니다.
3. DNS에 `loa-api` A 레코드(같은 고정 IP)를 추가합니다.
4. `docker compose -f docker-compose.prod.yml up -d --build` 후 `docker compose -f docker-compose.prod.yml up -d --force-recreate caddy`(바뀐 `Caddyfile`을 확실히 읽게 컨테이너를 새로 만듭니다).

1GB 서버이므로 API를 여러 개 올리면 메모리를 확인하세요(`free -h`, `docker stats --no-stream`).

---

## 문제 해결

| 증상                                                    | 확인할 것                                                                                                                                                                                                            |
| ------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `api`가 계속 재시작됨                                   | `logs api`에 `Invalid environment variables`가 있으면 `.env` 값 형식 오류입니다(어떤 변수인지 로그에 나옵니다). `Can't reach database server`면 앱이 시작할 때 DB에 연결하지 못한 것이니 `DATABASE_URL`을 확인하세요 |
| `api`가 `(unhealthy)`, health가 503 `"database":"down"` | `DATABASE_URL` 확인(6543 Transaction pooler, 비밀번호, 특수문자 인코딩). Supabase 프로젝트가 일시 중지(paused) 상태인지도 확인                                                                                       |
| `https://` 접속 불가, 인증서 오류                       | `logs caddy` 확인. DNS(`getent hosts budget-api.kanggu7.com`)가 고정 IP를 가리키는지, Lightsail 방화벽에 80/443이 열렸는지 확인한 뒤 `up -d --force-recreate caddy`                                                  |
| `migrate`가 연결 실패                                   | `DIRECT_URL`이 Session pooler(5432) 주소인지 확인. 직결 주소(`db.<project-ref>.supabase.co`)는 IPv4 서버에서 안 됩니다                                                                                               |
| 빌드 중 멈추거나 `Killed`                               | 메모리 부족입니다. 3단계 스왑이 켜져 있는지(`free -h`) 확인하고 다시 빌드하세요                                                                                                                                      |
| 프론트에서 CORS 오류                                    | `.env`의 `FRONTEND_ORIGIN`이 프론트 주소와 정확히 같은지(`https://`, 끝에 `/` 없음) 확인 후 `up -d --force-recreate api`                                                                                             |

인증서는 `caddy_data` 볼륨에 저장됩니다. `docker compose down -v`처럼 **`-v`를 붙이면 인증서가 지워지니** 쓰지 마세요(재발급은 되지만 Let's Encrypt 발급 횟수 제한에 걸릴 수 있습니다).
