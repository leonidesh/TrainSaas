# 接口契约
数据库列名=JSON camelCase。数字 id INTEGER PRIMARY KEY 全局唯一，tenantId INTEGER，时间 UTC ISO string，日期 YYYY-MM-DD。以下表 backend 建，所有列除 id/tenantId/关联id/active 为 TEXT，空可选字符串用 ''。
tenants(id,name,admin,token,zone,userZone,logo,signature) userZone=''跟随设备 logo=data URL；初始化时随机生成演示标识。
students(id,tenantId,code,name,englishName,email,phone,active,createdAt) active INTEGER 1/0
courses(id,tenantId,code,name,category,description,status,createdAt) draft/published/offline
enrollments(id,tenantId,studentId,courseId,status,createdAt,completedOn) enrolled/completed/withdrawn
证书模块创建 certificates 至少含 id,tenantId,enrollmentId,number,revokedAt (未吊销为NULL),expiresOn (长期为空字符串),issuedOn。供核心后端关联查询证书状态。
认证后端请求头 Authorization: Bearer <当前机构的演示标识>，req.tenantId 数字由backend扩展FastifyRequest。除 GET /api/tenants 无需认证。所有路径前缀 /api，JSON直接返回，错误4xx {message}。列表直接返回数组（仅证书分页）。二进制下载用fetch blob。
证书接口的操作者由 Authorization 请求头对应的租户管理员确定。请求正文中的 operator 不能指定身份，查询参数 operator 只筛选颁发人。批次按提交时的管理员记录操作。
GET /tenants -> Tenant[] (包含token全部字段)；PATCH /settings {name,zone,userZone,logo,signature} -> Tenant
GET /students, /courses 返回表数组；POST /students, /courses 新增；PATCH /students/:id, /courses/:id 修改部分字段。返回单条对象
GET /students/template 和 /students/export?ids=1,2,3 和 /courses/:id/export -> xlsx
POST /students/preview {file:base64不带前缀} -> [{row,name,englishName,email,phone,error,warning}]；POST /students/import {rows:上述数组} -> [{row,name,error,code}] 成功error为空
GET /enrollments 返回数组，每项含表字段和 studentName,studentCode,courseName,courseCode,certificateId,certificateNumber,certificateStatus('valid'|'expired'|'revoked'|'') 指最新一张。GET /enrollments/:id/logs -> [{action,createdAt,reason,operator}] 中文action
POST /enrollments {studentIds:number[],courseIds:number[]}，POST /enrollments/complete {ids:number[],completedOn} 都返回 [{studentId,courseId,ok:boolean,message}]。POST /enrollments/:id/withdraw 或 /undo {reason} -> {ok:true}

证书会话API：
GET /certificates?q=&studentCode=&studentId=&courseId=&operator=&status=&from=&to=&sort=issuedOn&order=desc&page=1&pageSize=20 -> {items:Cert[],total} sort=number/studentName/issuedOn/expiresOn，order asc/desc，operator为管理员名字
Cert={id,number,studentId,studentName,studentCode,courseId,courseName,enrollmentId,operator,issuedOn,expiresOn,status:valid/expired/revoked,createdAt,completedOn}
GET /certificates/:id -> Cert加 logs:[{action中文,operator,createdAt,reason,batchId}]，GET /certificates/:id/png 二进制
POST /certificates/preview {enrollmentId,issuedOn,expiresOn,requestId} -> PNG二进制；POST /certificates 同负载同requestId -> Cert；POST /certificates/:id/revoke {reason} -> {ok:true}
POST /batches/preview {courseId,issuedOn,expiresOn} -> Item[] status为pending/skipped
POST /batches {courseId,issuedOn,expiresOn,requestId} -> {id}；POST /batches/:id/retry {requestId} -> {id}
同一机构相同 requestId 和请求内容复用原批次，字段顺序不影响匹配。更换课程、日期、请求内容或重试目标返回 409。相同课程有待处理批次时，不同 requestId 创建新批次返回 409。批次完成后，每位学员的 status 为 issued、skipped 或 failed。处理中的 pending 仅表示暂未完成。
GET /certificates/export.csv（兼容 /certificates/export）返回带 BOM 的 UTF-8 CSV。复用列表筛选和排序，忽略分页，同值按证书编号降序。颁发日期为机构日历日期 issuedOn，允许补录。实际颁发时间根据 createdAt 转到机构时区，精确到分钟。
GET /batches?courseId=（可选，仅返回指定课程） -> Batch[]；GET /batches/:id -> Batch加items:Item[]；GET /batches/:id/zip 二进制
Batch={id,courseId,courseName,createdAt,issuedOn,expiresOn,total,issued,skipped,failed,done:boolean,downloadable:number}
Item={studentId,studentName,studentCode,enrollmentId,status:pending/issued/skipped/failed,reason,number}
所有requestId用crypto.randomUUID()。
